<script setup lang="ts">
import { useId } from 'vue'
const uid = useId()
</script>

<template>
<svg viewBox="0 0 400 500" fill="none" stroke-linejoin="round" stroke-linecap="round">
<title>素汐 · 提灯医师</title>
<defs>
 <linearGradient :id="uid + '-gold'" x1="0" y1="0" x2="1" y2=".85">
  <stop stop-color="#ffeed0"/><stop offset=".3" stop-color="#f5cc79"/><stop offset=".58" stop-color="#b27542"/><stop offset=".78" stop-color="#efbe67"/><stop offset="1" stop-color="#975330"/>
 </linearGradient>
 <linearGradient :id="uid + '-skin'" x1=".8" y1=".3" x2=".1" y2=".7">
  <stop stop-color="#eda568"/><stop offset=".7" stop-color="#9b4b37"/><stop offset="1" stop-color="#763731"/>
 </linearGradient>
 <linearGradient :id="uid + '-teal'" x2=".5" y2="1">
  <stop stop-color="#548688"/><stop offset=".43" stop-color="#21555f"/><stop offset=".75" stop-color="#153747"/><stop offset="1" stop-color="#0c202e"/>
 </linearGradient>
 <pattern :id="uid + '-hatch'" patternUnits="userSpaceOnUse" width="4" height="4"><path d="M0 4 4 0" stroke="#091625" stroke-width="1" opacity=".48"/></pattern>
 <g :id="uid + '-gem'" stroke="#fdd890" stroke-width="2"><path fill="#13293c" d="M0 -22 14 0 0 22 -14 0Z"/><path fill="#80e5d3" d="M0 -13 8 0 0 13 -8 0Z" stroke-width="1"/><path fill="#247985" stroke="none" d="M0 -12 7 0 0 12Z"/></g>
 <linearGradient :id="uid + '-indigo'" x1="0" y1=".2" x2=".9" y2=".6"><stop stop-color="#696988"/><stop offset=".4" stop-color="#373863"/><stop offset=".68" stop-color="#293455"/><stop offset="1" stop-color="#131d37"/></linearGradient>
 <linearGradient :id="uid + '-hair'" x2=".8" y2=".4"><stop stop-color="#281b29"/><stop offset=".45" stop-color="#764338"/><stop offset="1" stop-color="#3a202c"/></linearGradient>
 <linearGradient :id="uid + '-light'" x2=".25" y2="1"><stop stop-color="#cf5f37"/><stop offset=".7" stop-color="#ffcd72"/><stop offset="1" stop-color="#ffffca"/></linearGradient>
 <g :id="uid + '-lotus'" :fill="'url(#' + uid + '-gold)'" stroke="#523446" stroke-width="1">
  <path d="M0 0Q-24-2-24-15-8-12 0 0M0 0Q24-2 24-15 8-12 0 0M0 0Q-14-17 0-33 14-17 0 0Z"/>
 </g>
</defs>
<!-- Veil of the moon pool -->
<g stroke="#161829" stroke-width="3">
 <path :fill="'url(#' + uid + '-indigo)'" d="M75 399C-22 345 89 249 82 148 79 20 192 19 243 92 299 163 213 236 304 277L261 386Z"/>
 <path fill="#121c33" stroke="none" d="M92 119 85 244 31 346 69 321 69 390 254 288 258 149Z"/>
 <path stroke="#8184ad" stroke-width="2" d="M94 131Q85 120 85 208T48 284M104 139Q101 265 69 292M121 165Q116 239 105 265"/>
 <path stroke="#e3bf73" stroke-width="1.5" d="M51 359Q22 326 61 258T78 145M97 152Q100 229 68 274"/>
 <path :fill="'url(#' + uid + '-hair)'" d="M158 74C263 40 280 145 240 184Q229 205 267 225 253 226 244 219 261 260 300 236 262 285 235 247L238 292 88 308C66 257 116 238 106 193Q70 101 158 74Z"/>
 <!-- Portrait -->
 <path :fill="'url(#' + uid + '-skin)'" d="M149 189 115 270 181 343 218 279 197 210Z"/>
 <path fill="#592835" stroke="none" d="M144 228 205 269 199 217 156 185Z"/>
 <path :fill="'url(#' + uid + '-skin)'" d="M126 158Q112 144 109 165 117 191 134 190L151 213 188 236Q198 242 210 230L232 203 238 171 236 157 242 133Q225 83 182 92L135 125Z"/>
 <path fill="#773431" stroke="none" d="M120 163Q112 171 126 180L127 172ZM133 172Q141 201 167 211L190 235Q150 215 132 186ZM207 166 198 186 216 184Z"/>
 <path fill="#be6847" stroke="none" d="M132 145Q153 123 189 158L150 149 141 160ZM212 150 237 135 235 151 226 148ZM224 180 234 166 228 191 219 204Z"/>
 <path :fill="'url(#' + uid + '-hatch)'" stroke="none" d="M134 222 203 261 144 244ZM128 187 157 215 179 224 147 211Z"/>
 <path fill="#ffbf77" stroke="none" d="M155 173 183 168 175 177ZM206 180 207 161 214 182ZM234 166 225 170 232 172Z"/>
 <path fill="#8b2536" stroke="none" d="M183 198 197 195 204 197 210 195 222 196 212 204 199 206Z"/>
 <path stroke="#5b2131" stroke-width="1.8" d="M181 196Q200 203 222 196M195 185 201 187M215 185 211 187M198 212 207 212M117 166 125 170"/>
 <path stroke="#ffbf83" stroke-width="1.5" d="M198 203 204 203"/>
 <path fill="#3b2029" stroke-width=".5" d="M141 142Q161 125 190 147L186 149Q159 136 141 142M213 147Q230 132 239 138L237 141Q231 139 216 149Z"/>
 <path fill="#fff1c0" stroke-width="1.3" d="M153 157Q167 149 186 162 165 166 153 157ZM214 161Q224 150 235 155 228 163 214 161Z"/>
 <ellipse fill="#b08033" cx="171" cy="159" rx="5" ry="5.2"/><ellipse fill="#b08033" cx="225" cy="158" rx="4" ry="4.6"/>
 <path stroke-width="3.4" d="M147 151 154 156Q170 149 186 162M214 161Q223 151 233 155L240 150"/>
 <path fill="#fff4c8" stroke="none" d="M170 156h3v3h-3ZM225 155h2v3h-2Z"/>
 <path stroke="#6e2f30" stroke-width="2.5" d="M162 180h.1M149 170h.1M173 173h.1M165 169h.1M229 174h.1"/>
 <!-- Brown coils and circlet -->
 <path :fill="'url(#' + uid + '-hair)'" d="M120 151Q81 106 144 74C166 60 255 77 248 129L230 115 232 131Q200 119 179 87 177 112 156 129L168 104Q133 131 140 177L126 156Q142 205 116 220 129 198 120 151Z"/>
 <path stroke="#ba7052" stroke-width="1.8" d="M114 145Q102 85 156 87M119 120Q122 98 154 93M126 134 147 107M189 92Q203 112 221 116M198 92 230 111M106 183Q122 204 98 239M114 190Q129 206 103 249M238 192Q230 214 258 230M237 232Q258 261 280 247"/>
 <path :fill="'url(#' + uid + '-indigo)'" :stroke="'url(#' + uid + '-gold)'" d="M65 195C56 120 86 43 153 44Q223 39 263 127 225 81 177 82 108 84 87 189L80 168Z"/>
 <path fill="#8b8bab" opacity=".55" stroke="none" d="M70 165Q80 29 181 51 110 45 70 165M109 105Q136 65 205 83 156 54 109 105"/>
 <path stroke="#edc788" stroke-width="1.7" d="M78 146Q108 21 211 72M123 100Q148 118 194 110L237 89M114 113Q136 136 192 115L244 102"/>
 <path :fill="'url(#' + uid + '-gold)'" d="M129 76 122 35 147 56 172 10 192 59 220 44 214 84Q169 58 129 76Z"/>
 <path :fill="'url(#' + uid + '-indigo)'" stroke-width="1" d="M136 66 131 48 149 64 171 25 188 65 212 54 206 72Z"/>
 <use :href="'#' + uid + '-gem'" transform="translate(171 57) scale(1.05)"/>
 <use :href="'#' + uid + '-gem'" transform="translate(195 116) scale(.57)"/>
 <path stroke="#f4cd82" stroke-width="2" d="M124 182Q101 216 123 216 135 215 124 182M123 121Q108 141 120 183"/>
 <use :href="'#' + uid + '-gem'" transform="translate(122 213) scale(.7)"/>
 <use :href="'#' + uid + '-lotus'" transform="translate(123 136) rotate(-35) scale(1.1)"/>
</g><!-- Mantle, embroidered cuffs and lamp -->
<g stroke="#14182a" stroke-width="3">
 <path :fill="'url(#' + uid + '-indigo)'" d="M12 506 41 335Q44 286 122 262L155 309 217 266 289 327 346 507Z"/>
 <path :fill="'url(#' + uid + '-teal)'" d="M90 279 123 249Q158 282 188 293L211 257 250 281 196 480Z"/>
 <path fill="#151e3a" stroke="none" d="M131 286 189 311 215 277 184 382Z"/>
 <path stroke="#fdd691" stroke-width="2" d="M121 253 183 302 210 263M133 275 180 312 208 282M145 301 181 321 203 301"/>
 <path :fill="'url(#' + uid + '-indigo)'" :stroke="'url(#' + uid + '-gold)'" d="M7 435C26 372 5 294 110 256L123 241 169 375 193 425 222 249Q219 280 268 291L306 329 315 498H245L216 459 189 506 150 506 79 414Z"/>
 <path fill="#151f39" stroke="none" d="M55 391 106 309 82 366 113 343 99 390 118 430ZM138 383 184 465 142 430 191 497 199 422 223 336 196 449ZM239 292 278 421 259 413 265 447 230 385Z"/>
 <path :fill="'url(#' + uid + '-hatch)'" stroke="none" d="M18 405 82 316 55 389 123 342 65 408 12 430ZM148 423 190 479 187 500 138 500 90 389Z"/>
 <path :stroke="'url(#' + uid + '-gold)'" stroke-width="2" d="M23 410 79 393 130 467 148 500M18 421 78 404 112 456M113 264Q133 376 190 452L204 415 225 272M111 278Q81 325 172 462M234 272Q265 299 215 408M84 287Q47 319 40 368"/>
 <path stroke="#dac796" stroke-width="2" d="M69 412Q49 452 35 475M68 425 64 471 83 454M85 456 81 482 95 473"/>
 <use :href="'#' + uid + '-lotus'" transform="translate(65 382) rotate(15)"/>
 <use :href="'#' + uid + '-lotus'" transform="translate(78 340) rotate(28) scale(.65)"/>
 <use :href="'#' + uid + '-lotus'" transform="translate(48 343) rotate(15) scale(.65)"/>
 <path stroke="#eac783" stroke-width="2" d="M95 290Q148 374 228 300M90 302Q147 400 239 319"/>
 <use :href="'#' + uid + '-gem'" transform="translate(171 365) rotate(-7) scale(1.3)"/>
 <path :fill="'url(#' + uid + '-gold)'" d="M314 502 324 214H334L327 502Z"/>
 <path :fill="'url(#' + uid + '-indigo)'" :stroke="'url(#' + uid + '-gold)'" d="M314 500 316 410 329 441 326 500Z"/>
 <path :fill="'url(#' + uid + '-skin)'" d="M257 428 286 397 302 352 328 320 344 326 349 337 347 370 339 386 319 399 291 453Z"/>
 <path fill="#7d3432" stroke="none" d="M281 409 318 356 346 345 345 373 316 395 299 431Z"/>
 <path :fill="'url(#' + uid + '-skin)'" stroke-width="2" d="M316 340 339 339 352 348 351 357 342 366 342 374 331 385 318 381 321 371 314 364 318 354 310 350Z"/>
 <path stroke="#78312c" stroke-width="2" d="M317 354 337 353 347 358M321 371 333 370 341 366"/>
 <path :stroke="'url(#' + uid + '-gold)'" stroke-width="6" d="M291 392 314 406M285 398 308 414"/>
 <path :fill="'url(#' + uid + '-teal)'" :stroke="'url(#' + uid + '-gold)'" d="M220 499 272 391 321 428 300 500Z"/>
 <path :fill="'url(#' + uid + '-indigo)'" :stroke="'url(#' + uid + '-gold)'" d="M186 507 258 403 299 450 288 508Z"/>
 <use :href="'#' + uid + '-lotus'" transform="translate(245 490) rotate(31) scale(1.3)"/>
 <path stroke="#8fa2c5" stroke-width="1.5" d="M228 410Q250 340 246 318M256 318Q265 352 253 390M93 398Q134 447 146 488M75 335Q116 351 145 419M37 352Q76 292 98 289"/>
 <path stroke="#efce8a" stroke-width="1.7" d="M208 495 259 420 292 454M218 493 228 487 224 480 240 476 237 464 248 463 248 455 257 454 257 443 269 449 269 440M137 377 115 331 113 358 104 332 102 339"/>
 <!-- The lit staff -->
 <path :fill="'url(#' + uid + '-gold)'" d="M329 88 337 110 377 143 361 223 329 263 296 223 279 143 321 110Z"/>
 <path :fill="'url(#' + uid + '-teal)'" d="M284 147 329 119 373 147 348 222 329 235 310 222Z"/>
 <path :fill="'url(#' + uid + '-light)'" :stroke="'url(#' + uid + '-gold)'" stroke-width="2" d="M294 155 329 141 363 155 350 206 329 218 307 206Z"/>
 <path fill="#fff5b4" stroke="none" d="M334 151Q333 164 341 177T329 204Q305 196 317 174L319 183Z"/>
 <path stroke="#fff6be" stroke-width="1.7" d="M329 60V78M291 97 303 111M367 96 357 110M381 170H395M260 170H275"/>
 <path :fill="'url(#' + uid + '-gold)'" d="M299 206 312 214 329 203 347 214 360 206 351 227 329 236 307 227Z"/>
 <use :href="'#' + uid + '-gem'" transform="translate(329 229) scale(.85)"/>
 <use :href="'#' + uid + '-lotus'" transform="translate(329 124)"/>
 <path stroke="#fae095" stroke-width="3" d="M320 264 337 264M320 270 337 270M320 276 337 276"/>
</g>
</svg>
</template>
