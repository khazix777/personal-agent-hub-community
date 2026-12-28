<script setup lang="ts">
defineProps<{ app: 'spark' | 'aero' }>()
</script>

<template>
  <g v-if="app === 'spark'">
    <defs>
      <linearGradient id="spark-sunset" x2="0" y2="1">
        <stop stop-color="#584366"/><stop offset=".54" stop-color="#f48163"/><stop offset="1" stop-color="#ffce75"/>
      </linearGradient>
    </defs>
    <path fill="url(#spark-sunset)" d="M0 0h340v165H0z"/>
    <circle cx="181" cy="109" r="88" fill="#fff6a3" opacity=".19"/>
    <circle cx="181" cy="109" r="76" fill="#ffdd94"/>
    <path d="M0 62h41l19-5h63M240 47h91M57 40h37m124 37h64" stroke="#ffe0a0" stroke-width="2" opacity=".65"/>
    <path fill="#8e5460" d="M0 36l32 6v43h18V74l18-8v36h12V82h14v23h15v-6h17v40h115V85l9-7 14 3v14h14V55h19v7l25-7v-9h18v119H0z"/>
    <path fill="#513d58" d="M0 88h17V72l26 3v39l8 4v12h22v-28l9 2 22 20v10h130v-10h19v-14h21v15h15V86l21-8 30 2v85H0z"/>
    <path d="M0 113q80 11 140 32l90-3 110-30v11l-87 26v16H79v-25L0 124z" fill="#253449"/>
    <path d="M0 112q57 6 118 25m135-2 87-24" stroke="#ffa561" stroke-width="2"/>
    <path d="M0 140l46-1 29 7 55-6 112-3 39 10 59-3v21H0z" fill="#192937"/>
    <g fill="#fff2a6">
      <path v-for="(point,i) in ['75 75','122 27','238 109','270 42','44 99','286 93']" :key="point"
        :transform="`translate(${point}) scale(${i%2 ? .7 : 1})`" d="M0-7 2-2 7 0 2 2 0 7-2 2-7 0-2-2Z"/>
    </g>
    <g stroke="#13353e" stroke-linejoin="round" stroke-linecap="round" stroke-width="3">
      <path d="M164 103q-21-7-38-3T75 91l14 15-20 3q23 14 53 5t40 9" fill="#ff675c"/>
      <path d="M138 112q-4 11-3 23l-6 5q-3 6 11 5l18-1 7-5 19 1q4 7 22 3l-3-9 7-23-41-15z" fill="#25b7a1"/>
      <path d="M159 137q3-32 32-23l3 23" fill="#fffae7" stroke="none"/>
      <path d="M135 98q15 22 72 11l-3 9q-51 11-69-10z" fill="#ff675c"/>
      <g v-for="side in [-1,1]" :key="side" :transform="`translate(174 0) scale(${side} 1)`">
        <path d="M25 60q27-5 49-25-1 27-15 30l6 4q-6 10-25 10l4 5-18 2z" fill="#72f1cb"/>
        <path d="M35 67l25-15-10 14-13 6" fill="#179e96" stroke="none"/>
      </g>
      <path d="M126 86q0-36 46-39 40-2 50 31l6 6-7 3 5 6-9 1q-8 20-45 17-35 0-45-15l-8-6z" fill="#72f1cb"/>
      <path d="M142 94q4-14 22-9l13 4 11-6q21-7 25 11-9 14-39 14-24 0-32-14" fill="#f6ffdf" stroke="none"/>
      <path d="M168 59l4-18-14 3 14-28 18-3-12 18 14-2z" fill="#fff570"/>
      <g fill="#123647" stroke="none">
        <ellipse v-for="cx in [156,201]" :key="cx" :cx="cx" cy="79" rx="6.5" ry="9"/>
        <circle v-for="cx in [158,203]" :key="cx" :cx="cx" cy="76" r="2.8" fill="white"/>
      </g>
      <path d="M171 92q4 5 8-1 5 6 9 0" stroke-width="2.2"/>
      <circle cx="164" cy="115" r="5" fill="#ffe779" stroke-width="2"/>
    </g>
  </g>
  <g v-else>
    <defs>
      <linearGradient id="aero-night" x2="0" y2="1">
        <stop stop-color="#141d4e"/><stop offset=".68" stop-color="#225da0"/><stop offset="1" stop-color="#78dbea"/>
      </linearGradient>
    </defs>
    <path fill="url(#aero-night)" d="M0 0h340v165H0z"/>
    <circle cx="129" cy="76" r="54" fill="#2e6ca1" stroke="#75dcf2"/>
    <path d="M81 51q34-40 76-12t24 50q-15-26-53-26T81 51" fill="#58b8d4" opacity=".48"/>
    <ellipse cx="129" cy="76" rx="112" ry="15" transform="rotate(-24 129 76)" stroke="#76edff" stroke-width="3" opacity=".8"/>
    <g fill="#c8fdff">
      <circle v-for="i in 32" :key="i" :cx="i * 87 % 340" :cy="i * i * 17 % 129" :r="i%4 ? .65 : 1.4"/>
      <path d="m66 40 2 5 5 2-5 2-2 5-2-5-5-2 5-2zM270 66l2 6 5 2-5 2-2 6-2-6-4-2 4-2z"/>
    </g>
    <path d="M0 114q31-25 53 11 12-15 41 10 40-13 91 13 17-34 53-21 12-27 42-19 19-33 60-17v74H0Z" fill="#5896d9"/>
    <path d="M0 128q35-20 62 10 18-10 45 14l107 5q9-30 37-22 14-25 40-12 14-20 49-16v58H0Z" fill="#91d8f2"/>
    <g transform="translate(175 81) rotate(35)" stroke-linejoin="round">
      <g v-for="side in [-1,1]" :key="side" :transform="`scale(${side} 1)`">
        <path d="M3 34l2 90 10-90m8 0 1 60 5-60" fill="#78faff"/>
        <path d="M5 34l1 64 6-64m12 0 1 46 2-46" fill="white"/>
        <g stroke="#17264d" stroke-width="2">
          <path d="M6-46 19-16 75 25 77 37 26 28 15 38 5 33Z" fill="#eff2ec"/>
          <path d="M25 8l47 17 5 12-48-8zM59 16V-4l7 12 3 13z" fill="#ff5249"/>
          <path d="M16-8 24-15 32 3l-1 33-12 3-6-8Z" fill="#ea514d"/>
          <path d="m19 21 13-4v7l-13 5z" fill="#ffc964"/>
          <path d="m19 30 25 12-2 5-22-3z" fill="#e5e9ff"/>
        </g>
      </g>
      <path d="M0-70q13 23 14 55l5 37-7 13h-24l-7-13 5-37q1-32 14-55Z" fill="#fb5e50" stroke="#152343" stroke-width="2"/>
      <path d="M0-67 5-36 0-19-5-36ZM-14-7 0 9 14-7 11 8 0 23-11 8Z" fill="#fff7dc"/>
      <path d="M0-43q13 20 8 31L0-6l-8-6q-5-11 8-31Z" stroke="#1c2d53" stroke-width="3" fill="#5de9fd"/>
      <path d="m-5-18 4-15-1 17z" fill="white"/>
    </g>
    <path d="m290 165 50-7m-317-5 41-11m-27 23 49-14m173-47 51-38M36 98l36-43" stroke="#f9ffff" opacity=".65" stroke-width="2"/>
  </g>
</template>
