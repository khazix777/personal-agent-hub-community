<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{ region: number }>()
const sky = computed(() => [
  ['#43658b', '#f98c76', '#ffda96', '#ffd779'],
  ['#1d234a', '#206d79', '#87e9b8', '#56e4c5'],
  ['#292953', '#537ac3', '#b4eafa', '#9fd5ff'],
  ['#501638', '#de3c4e', '#ffae65', '#ff7b35'],
  ['#071938', '#3465b1', '#87cdf8', '#6ed6ff'],
  ['#111740', '#39539a', '#91ffe4', '#83f7f7'],
  ['#291350', '#9856a9', '#ffd191', '#ffbb49'],
  ['#0a0c26', '#631849', '#fa605e', '#ff6284'],
][props.region])
</script>

<template>
  <svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <linearGradient id="spark-sky" x2="0" y2="1">
        <stop :stop-color="sky[0]" /><stop offset=".35" :stop-color="sky[1]" />
        <stop offset=".58" :stop-color="sky[2]" /><stop offset="1" stop-color="#9f5d71" />
      </linearGradient>
      <linearGradient id="spark-glow" x2="0" y2="1">
        <stop stop-color="#fffde2"/><stop offset="1" :stop-color="sky[3]" />
      </linearGradient>
      <g id="spark-fir">
        <path d="M-8 0L-6-38 -51-30 -21-70 -41-62 -16-108 -33-97 0-170 29-99 16-105 41-60 20-70 49-29 5-37 8 0Z"/>
      </g>
      <g id="spark-pylon" fill="none" stroke="currentColor" stroke-width="9">
        <path d="M-32 0L-8-269 10-269 35 0 M-25-30L19-120H-18L26-30 M-14-122L12-204H-12L14-122 M-58-220L0-244L58-220Z M-47-167L0-193L47-167Z"/>
        <path d="M-50-214V-194M48-214V-194M-34-164V-147M34-164V-147" stroke-width="13"/>
      </g>
    </defs>
    <path d="M0 0H1600V900H0Z" fill="url(#spark-sky)"/>
    <circle cx="531" cy="399" r="244" :fill="sky[3]" opacity=".31"/>
    <circle cx="531" cy="399" r="195" :fill="sky[2]" opacity=".34"/>
    <circle cx="531" cy="399" r="170" fill="url(#spark-glow)"/>
    <g v-if="region === 4" transform="translate(531 399)" fill="#295290">
      <path v-for="i in 20" :key="i" :transform="`rotate(${18 * i})`" d="M-18 -213H18L26 -178H-26Z"/>
      <circle r="170" stroke="#295290" stroke-width="32" fill="none"/>
    </g>
    <g v-if="region === 5" opacity=".65">
      <path d="M0 0Q262 278 659 113T1600 12V0H1494Q1039 -84 654 79T0 -117Z" fill="#66ffc6"/>
      <path d="M0 118C479 398 665 -111 1098 50Q848 -31 532 167T0 118" fill="#78e8fc"/>
    </g>
    <g v-if="region === 6" transform="translate(531 399)" fill="#7b4176">
      <path v-for="i in 12" :key="i" :transform="`rotate(${30 * i})`" d="M0 -177L13 -150L0 -110L-13 -150Z"/>
      <path d="M-9 0L-69 -66L1 -16L58 -120L13 6Z"/>
    </g>
    <g v-if="region === 7">
      <circle cx="531" cy="399" r="159" fill="#231232"/>
      <path d="M61 465L526 388L1074 283L529 407Z" fill="#ff9cbe"/>
      <path d="M645 115L880 0L716 107L761 101L620 240L695 114Z" fill="#d84c89"/>
    </g>
    <path :fill="sky[2]" opacity=".6" d="M-50 305L253 290 227 280 350 281 328 277 512 274 280 255 220 268 120 247 63 266 2 258Z M448 347L937 299 949 325 1317 312 1548 391 1152 377 848 357 862 341Z M104 408L634 371 470 371 431 358 406 362 357 351 267 360 239 374Z"/>
    <path fill="#ae6572" opacity=".65" d="M0 347L178 435 329 411 449 483 597 429 720 482 806 450 980 411 1271 451 1600 260 V900H0Z"/>
    <path fill="#895971" d="M0 385L86 333 150 467 291 444 415 504 551 518 605 495 681 505 879 380 1043 466 1351 396 1600 456 V900H0Z"/>
    <g fill="#70536c">
      <path d="M70 594V421H104V464H145V339L177 317 214 341V390H240V449H256V400L291 412V504H316V485H347V556H453V510H490V541H560V496H604V451L632 460V427H651L669 411V559H697V365L760 350V436H827V407L871 410V331H946V457H1222V305H1318V424H1363V369H1444V587Z"/>
      <use href="#spark-pylon" transform="translate(312 519) rotate(6) scale(.51)" color="#70536c"/>
      <use href="#spark-pylon" transform="translate(788 490) rotate(-8) scale(.71)" color="#70536c"/>
    </g>
    <path fill="#ffbb83" d="M153 346h14v7h-14zM176 373h12v12h-12zM177 397h12v8h-12zM177 422h12v8h-12zM269 423h7v21h-7zM712 379h24v12h-24zM712 412h24v12h-24zM718 462h24v12h-24z"/>
    <path fill="none" stroke="#70536c" stroke-width="2" d="M297 411Q571 557 760 357M298 431Q560 592 752 383"/>
    <path fill="#504563" d="M0 458L168 518 242 569 470 596 650 561 768 504 959 531 1340 341 1600 461V900H0Z"/>
    <g fill="#313b53">
      <path d="M0 515L386 602 372 630 284 616 278 629 258 775 216 768 228 614 210 598 0 559Z M729 616L1600 372 1600 453 907 602 882 626 901 800 838 819 821 640 801 628 752 651Z"/>
      <use href="#spark-fir" transform="translate(162 667) scale(.75)"/>
      <use href="#spark-fir" transform="translate(205 714) scale(.55)"/>
      <use href="#spark-fir" transform="translate(770 718) scale(.73)"/>
      <use href="#spark-fir" transform="translate(700 713) scale(.5)"/>
      <use href="#spark-fir" transform="translate(676 691) scale(.35)"/>
      <use href="#spark-pylon" transform="translate(65 690) rotate(8) scale(1.72)" color="#313b53"/>
    </g>
    <path fill="none" stroke="#313b53" stroke-width="6" d="M-52 103Q139 430 311 405 M17 262Q160 461 296 435 M181 361Q230 435 291 434"/>
    <path fill="#163444" d="M0 593L177 680 310 737 509 718 701 802 829 663 1323 621 1600 597V900H0Z"/>
    <g fill="#102737">
      <use href="#spark-fir" transform="translate(22 835) scale(2.4)"/>
      <use href="#spark-fir" transform="translate(124 845) scale(1.35)"/>
      <use href="#spark-fir" transform="translate(190 852) scale(.86)"/>
      <use href="#spark-fir" transform="translate(863 867) scale(2)"/>
      <use href="#spark-fir" transform="translate(970 840) scale(1.5)"/>
      <use href="#spark-fir" transform="translate(1575 770) scale(2.4)"/>
      <path d="M0 748L257 767 286 727 678 705 766 778 1021 722 1600 519V900H0Z"/>
    </g>
    <path d="M280 725L411 700 426 704 515 696 505 704 666 699 703 724 608 741 402 749Z" fill="#55626a"/>
    <path d="M282 725L453 712 434 710 668 697 660 704 492 717Z" fill="#ffab77"/>
    <g fill="none" stroke="#6c4454" stroke-width="4" stroke-linecap="round">
      <path d="M590 288l13 4 10-11M631 261l14 8 14-13M666 282l7 4 10-8 M382 350l13 3 12-9"/>
    </g>
  </svg>
</template>
