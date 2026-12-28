<template>
  <g>
    <defs>
      <linearGradient id="dew-sky" x2="0" y2="1">
        <stop stop-color="#7dcfd4"/><stop offset="1" stop-color="#fff3af"/>
      </linearGradient>
      <linearGradient id="dew-leaf" x2="0" y2="1">
        <stop stop-color="#ceeb57"/><stop offset="1" stop-color="#55b55d"/>
      </linearGradient>
      <linearGradient id="dew-bell" x2="0" y2="1">
        <stop stop-color="#fff8bf"/><stop offset=".72" stop-color="#ffcf54"/><stop offset="1" stop-color="#ef8441"/>
      </linearGradient>
    </defs>
    <path fill="url(#dew-sky)" d="M0 0h340v165H0z"/>
    <circle cx="253" cy="42" r="30" fill="#fffad0"/>
    <path fill="#fffdeb" d="M0 40Q15 15 35 25Q63-4 84 26Q109 20 118 40ZM165 53q15-13 26-10 21-27 46 0 22 0 35 10Z"/>
    <path fill="#65b59b" d="M0 87q50-44 97-15T210 81T340 54v111H0z"/>
    <path fill="#3a8b73" d="M0 80q68-24 121 21t111-4q65-40 108-21v89H0z"/>
    <path fill="#acda5e" d="M0 106q108-33 191 0t149-14v73H0z"/>
    <path fill="#5da855" d="M0 127q58-21 142 4t198-15v49H0z"/>
    <g stroke="#274f3e" stroke-width="3.5" stroke-linejoin="round">
      <g fill="url(#dew-leaf)">
        <path d="M120 133q-12-50 1-76Q84 57 83 17q44-1 46 29 24-36 58-22-13 36-51 35-12 24-3 74Z"/>
        <path d="M125 143Q70 148 55 105q41-9 70 38Zm0 0q18-50 66-39-14 42-66 39Z"/>
      </g>
      <path d="M74 86Q88 35 127 44q39 9 43 45 2 12 17 19-19 21-36 12-23 29-50 4-21 9-41-12 10-10 14-26Z" fill="url(#dew-bell)"/>
      <path d="M99 54q9-5 21-4" stroke="white" stroke-width="5" stroke-linecap="round"/>
      <path d="M126 96q6 9 13-1" stroke-linecap="round"/>
      <path d="M244 125q-26-19-13-40l-1-20 20 9q13-6 27-2l15-13-1 23q20 27-2 42l-4 9-14-4h-13l-11 6Z" fill="#65528e"/>
      <path d="M231 98q2-13 18-13 33-9 31 15-7 21-39 13-11-3-10-15Z" fill="#362e57"/>
    </g>
    <g fill="#403136">
      <ellipse cx="113" cy="87" rx="6" ry="9"/><ellipse cx="150" cy="85" rx="6" ry="9"/>
      <ellipse cx="103" cy="103" rx="9" ry="4" fill="#ee7f4d"/><ellipse cx="160" cy="99" rx="8" ry="4" fill="#ee7f4d"/>
    </g>
    <path d="m237 91 12 6q-11 11-12-6Zm34-2-12 8q14 10 12-8Z" fill="#ffe684"/>
    <g fill="#fff6be">
      <path v-for="i in 6" :key="i" :transform="'translate(' + (i*63-43) + ' ' + (i%2?34:135) + ')'" d="M0-9 3-2 8 0 2 3 0 9-2 3-8 0-3-2Z"/>
    </g>
    <path fill="#276c4f" d="M0 107q21 4 28 35 39-15 57 23H0Zm340 1q-31-1-33 33-19-8-45 24h78Z"/>
    <g v-for="i in 5" :key="i" :transform="'translate('+(i*68-38)+' '+(150+7*Math.sin(i*8))+')'">
      <circle v-for="j in 5" :key="j" :transform="'rotate('+72*j+')'" cy="5" r="4.6" fill="#fff3dc"/>
      <circle r="4" fill="#ffab32"/>
    </g>
  </g>
</template>
