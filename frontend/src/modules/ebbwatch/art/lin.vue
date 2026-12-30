<script setup lang="ts">
import { useId } from 'vue'
const uid = useId()
</script>

<template>
<svg viewBox="0 0 400 500" fill="none" stroke-linejoin="round" stroke-linecap="round">
<title>阮临 · 守潮骑士</title>
<defs>
 <linearGradient :id="uid + '-gold'" x1="0" y1="0" x2="1" y2=".85">
  <stop stop-color="#ffeed0"/><stop offset=".3" stop-color="#f5cc79"/><stop offset=".58" stop-color="#b27542"/><stop offset=".78" stop-color="#efbe67"/><stop offset="1" stop-color="#975330"/>
 </linearGradient>
 <linearGradient :id="uid + '-skin'" x1=".8" y1=".3" x2=".1" y2=".7">
  <stop stop-color="#ffe2b8"/><stop offset=".7" stop-color="#c97a59"/><stop offset="1" stop-color="#763731"/>
 </linearGradient>
 <linearGradient :id="uid + '-teal'" x2=".5" y2="1">
  <stop stop-color="#548688"/><stop offset=".43" stop-color="#21555f"/><stop offset=".75" stop-color="#153747"/><stop offset="1" stop-color="#0c202e"/>
 </linearGradient>
 <pattern :id="uid + '-hatch'" patternUnits="userSpaceOnUse" width="4" height="4"><path d="M0 4 4 0" stroke="#091625" stroke-width="1" opacity=".48"/></pattern>
 <g :id="uid + '-gem'" stroke="#fdd890" stroke-width="2"><path fill="#13293c" d="M0 -22 14 0 0 22 -14 0Z"/><path fill="#80e5d3" d="M0 -13 8 0 0 13 -8 0Z" stroke-width="1"/><path fill="#247985" stroke="none" d="M0 -12 7 0 0 12Z"/></g>
 <linearGradient :id="uid + '-silk'" x2=".5" y2="1"><stop stop-color="#f27249"/><stop offset=".48" stop-color="#bb3527"/><stop offset="1" stop-color="#571e27"/></linearGradient>
 <radialGradient :id="uid + '-iron'" cx=".3" cy=".2" r=".75"><stop stop-color="#c0c388"/><stop offset=".4" stop-color="#638278"/><stop offset=".7" stop-color="#294950"/><stop offset="1" stop-color="#101c29"/></radialGradient>
</defs>
<!-- Banner, lance and windblown knot -->
<g stroke="#161c2a" stroke-width="3">
 <path :fill="'url(#' + uid + '-silk)'" d="M213 308C115 217 85 285 4 185 28 244 105 257 116 289 71 259 49 303 7 257 35 328 97 282 136 354Z"/>
 <path fill="#ff9b57" stroke="none" d="M11 201C57 248 86 242 113 258 57 246 22 221 11 201M17 273Q36 292 79 282 32 298 17 273"/>
 <g transform="rotate(-11 62 230)">
  <path fill="#5a362a" :stroke="'url(#' + uid + '-gold)'" d="M57 123H67V530H57Z"/>
  <path :fill="'url(#' + uid + '-teal)'" :stroke="'url(#' + uid + '-gold)'" d="M62 8 80 98 62 135 44 98Z"/>
  <path :fill="'url(#' + uid + '-gold)'" stroke="none" d="M62 8V121L51 97Z"/>
  <path :fill="'url(#' + uid + '-gold)'" d="M41 108 62 134 83 108 69 144H55Z"/>
  <path stroke="#e35b3b" stroke-width="6" d="M56 146H68M56 154H68M56 162H68"/>
  <path stroke="#fcd995" stroke-width="2" d="M56 190 68 174M56 204 68 188M56 218 68 202"/>
 </g>
 <path fill="#102031" d="M171 207C96 219 76 163 112 102 77 84 88 18 138 21 170 6 202 46 176 82L238 103Z"/>
 <path stroke="#42616c" stroke-width="2" d="M114 94C69 44 159-13 168 62 161 33 118 39 111 63M175 57C142 19 91 60 125 91M131 23Q78 50 111 87M109 77Q114 29 156 34M117 106Q76 177 145 194"/>
 <path stroke="#c49a66" stroke-width="1" d="M107 89Q77 26 146 22M133 67Q146 48 176 57M110 104C62 143 84 213 141 207 87 213 77 174 87 157"/>
 <path :fill="'url(#' + uid + '-gold)'" d="M103 111 98 87 152 59 186 65 151 76Z"/>
 <path :fill="'url(#' + uid + '-gold)'" stroke-width="1.5" d="M80 50 101 58 108 71 207 110 97 74 86 77Z"/>
 <path fill="#921e24" d="M113 89Q126 99 114 124L104 91Z"/>
 <path fill="#132433" d="M145 221C76 163 116 68 187 69 225 54 278 107 253 162L200 217Z"/>
 <!-- Face -->
 <path :fill="'url(#' + uid + '-skin)'" d="M160 183 151 264 222 304 229 220 182 159Z"/>
 <path fill="#722e2c" stroke="none" d="M156 207 224 264 227 221 174 180Z"/>
 <path :fill="'url(#' + uid + '-skin)'" d="M156 186C139 172 143 147 157 158L164 165 173 127 220 99Q257 114 252 149L250 159 259 180Q258 183 251 186L249 198Q248 224 222 239C209 240 172 219 165 192Z"/>
 <path fill="#af5243" stroke="none" d="M159 184Q147 165 154 164L166 182 166 190M243 162 238 181 247 187 257 182 246 180Z"/>
 <path fill="#bd6a52" stroke="none" d="M171 193 182 209 213 231 225 237Q182 223 170 199M178 150 198 142 225 159 193 151 180 162M237 147 248 149 250 158 241 157"/>
 <path fill="#fce6ba" stroke="none" d="M184 177 215 173 202 183Z"/>
 <path :fill="'url(#' + uid + '-hatch)'" stroke="none" d="M165 189 190 211 217 233 171 206M175 224 222 253 220 270 163 239"/>
 <path stroke="#702e2b" stroke-width="1.5" d="M156 178Q163 183 158 172M238 187 243 188M222 212 233 214"/>
 <path fill="#b94438" stroke="none" d="M216 202 234 197 242 199 248 198 241 206 230 207Z"/>
 <path stroke="#612531" stroke-width="1.8" d="M217 202 241 202 247 199"/>
 <path fill="#171927" stroke-width="1" d="M175 144Q185 135 193 137L226 150 218 152 190 142ZM239 148Q255 131 252 143Z"/>
 <path fill="#fff5d6" stroke-width="1" d="M187 158Q199 148 219 162 201 168 187 158M239 159Q244 151 250 154L249 162Z"/>
 <ellipse fill="#1c6c70" cx="207" cy="160" rx="5" ry="5.5"/><ellipse fill="#1c6c70" cx="247" cy="158" rx="3" ry="4"/>
 <path stroke-width="3.5" d="M180 153 188 157Q199 150 219 162M239 159 247 153 251 152"/>
 <path fill="#ffead2" stroke="none" d="M203 157h3v3h-3ZM245 155h2v2h-2Z"/>
 <path stroke="#ba5645" stroke-width="1" d="M193 166 203 168M199 177 202 174M203 177 206 174M207 177 210 174"/>
 <!-- swept raven locks -->
 <path fill="#101e2e" stroke-width="2" d="M121 184C82 85 198 42 234 87 240 128 178 123 179 195L170 163C171 215 143 203 146 238 127 212 175 190 146 168Q133 196 153 213Z"/>
 <path fill="#2e4855" stroke="none" d="M124 161Q99 91 192 77 137 92 124 161M130 172Q118 83 215 83 182 85 148 150L151 130ZM159 162Q159 121 207 99L177 128 199 117Q168 143 159 162"/>
 <path stroke="#527782" stroke-width="1.5" d="M129 181Q102 91 201 79M222 91Q135 96 142 184M147 157Q153 98 227 87M167 161Q165 129 215 106M234 92Q250 89 258 129"/>
 <path stroke="#be9a67" stroke-width="1.2" d="M117 168Q105 99 180 77M223 92Q184 92 155 128M180 150C195 123 243 115 230 82M152 189C153 205 123 212 140 241M240 107Q260 126 273 125"/>
 <path :fill="'url(#' + uid + '-gold)'" stroke-width="1" d="M94 140Q140 121 153 94 147 128 94 146L112 137ZM107 148Q139 137 143 130L128 147Z"/>
 <use :href="'#' + uid + '-gem'" transform="translate(149 204) scale(.65)"/>
</g><!-- Bronze cuirass and a red sea-cloak -->
<g stroke="#101722" stroke-width="3">
 <path :fill="'url(#' + uid + '-teal)'" d="M38 505 55 393Q61 318 131 295L213 272 284 293 337 400 302 515Z"/>
 <path :fill="'url(#' + uid + '-iron)'" :stroke="'url(#' + uid + '-gold)'" d="M129 342 233 298Q319 312 301 411L258 500H122Z"/>
 <path fill="#14333c" :stroke="'url(#' + uid + '-gold)'" d="M143 374Q186 401 245 450L263 396 298 354 284 500H125Z"/>
 <path stroke="#ce9b56" stroke-width="1.5" d="M193 443 240 477 282 398M180 450 239 491 277 422M202 383 246 430 256 401"/>
 <path :fill="'url(#' + uid + '-silk)'" d="M112 217Q159 233 211 266L238 246 249 269Q229 311 258 315C221 357 135 323 95 347L136 271Z"/>
 <path fill="#702026" stroke="none" d="M126 243Q157 254 186 283L225 270 159 296 239 290Q222 311 141 313L110 320 140 269M142 241 207 277 228 256 205 265Z"/>
 <path stroke="#f68850" stroke-width="2" d="M126 237 187 268M138 286 166 283M130 310Q156 312 194 302M173 291Q207 292 242 272"/>
 <path :stroke="'url(#' + uid + '-gold)'" stroke-width="3" d="M119 225 184 255M116 331Q137 318 199 326L239 311"/>
 <path :fill="'url(#' + uid + '-iron)'" :stroke="'url(#' + uid + '-gold)'" d="M61 391Q128 368 194 413L178 501H40Z"/>
 <path :fill="'url(#' + uid + '-teal)'" :stroke="'url(#' + uid + '-gold)'" d="M47 388Q114 334 196 400L190 450Q109 415 39 444ZM41 457Q114 428 189 464L181 502Q111 473 38 502Z"/>
 <path :fill="'url(#' + uid + '-iron)'" :stroke="'url(#' + uid + '-gold)'" d="M27 375C49 248 200 291 210 413 147 380 75 408 27 375Z"/>
 <path :fill="'url(#' + uid + '-hatch)'" stroke="none" d="M50 372Q173 342 187 360L208 404Q148 382 50 384Z"/>
 <path :fill="'url(#' + uid + '-gold)'" stroke="#392629" stroke-width="1" d="M30 358Q40 272 153 290L124 297Q86 327 57 321ZM79 365Q109 373 129 331 122 373 167 372L140 377 116 364 95 372Z"/>
 <path stroke="#eed694" stroke-width="1.5" d="M36 371Q73 276 152 314M42 377Q59 338 86 333M65 378Q100 389 149 383L197 397M50 435Q127 411 180 438M54 484Q115 467 177 491"/>
 <use :href="'#' + uid + '-gem'" transform="translate(113 349) rotate(12)"/>
 <use :href="'#' + uid + '-gem'" transform="translate(229 329) scale(1.25)"/>
 <path stroke="#c19963" stroke-width="1.5" d="M49 403 58 412 67 405 79 416 91 406 103 413 115 406 128 418 139 413 152 424M60 412 79 423 95 412 103 418 114 414 129 424M63 466Q125 447 178 474"/>
 <path stroke="#87babb" stroke-width="1.5" d="M87 373Q68 368 84 346M142 329Q163 336 168 352M73 373Q52 363 79 344M147 325Q173 337 175 351"/>
 <!-- The tide shield -->
 <path :fill="'url(#' + uid + '-teal)'" :stroke="'url(#' + uid + '-gold)'" stroke-width="6" d="M231 520 268 345Q328 329 377 260L424 357V518Z"/>
 <path fill="#153341" stroke="#e5b66e" stroke-width="2" d="M248 519 279 354Q336 336 373 288L408 364 389 507Z"/>
 <path :fill="'url(#' + uid + '-gold)'" d="M281 426C337 394 280 378 315 373 301 399 347 403 369 363 363 421 314 433 281 426M276 440Q345 445 378 379L354 458 331 467 318 450 283 470Z"/>
 <path stroke="#73a8a5" stroke-width="2" d="M299 408Q280 377 321 363 304 412 375 348M269 483 316 459 330 476 366 453"/>
 <use :href="'#' + uid + '-gem'" transform="translate(365 335) rotate(14) scale(.85)"/>
</g>
</svg>
</template>
