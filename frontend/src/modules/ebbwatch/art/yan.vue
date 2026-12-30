<script setup lang="ts">
import { useId } from 'vue'
const uid = useId()
</script>

<template>
<svg viewBox="0 0 400 500" fill="none" stroke-linejoin="round" stroke-linecap="round">
<title>晏青 · 守潮射手</title>
<defs>
 <linearGradient :id="uid + '-gold'" x1="0" y1="0" x2="1" y2=".85">
  <stop stop-color="#ffeed0"/><stop offset=".3" stop-color="#f5cc79"/><stop offset=".58" stop-color="#b27542"/><stop offset=".78" stop-color="#efbe67"/><stop offset="1" stop-color="#975330"/>
 </linearGradient>
 <linearGradient :id="uid + '-skin'" x1=".8" y1=".3" x2=".1" y2=".7">
  <stop stop-color="#f8c89a"/><stop offset=".7" stop-color="#bc7050"/><stop offset="1" stop-color="#763731"/>
 </linearGradient>
 <linearGradient :id="uid + '-teal'" x2=".5" y2="1">
  <stop stop-color="#548688"/><stop offset=".43" stop-color="#21555f"/><stop offset=".75" stop-color="#153747"/><stop offset="1" stop-color="#0c202e"/>
 </linearGradient>
 <pattern :id="uid + '-hatch'" patternUnits="userSpaceOnUse" width="4" height="4"><path d="M0 4 4 0" stroke="#091625" stroke-width="1" opacity=".48"/></pattern>
 <g :id="uid + '-gem'" stroke="#fdd890" stroke-width="2"><path fill="#13293c" d="M0 -22 14 0 0 22 -14 0Z"/><path fill="#80e5d3" d="M0 -13 8 0 0 13 -8 0Z" stroke-width="1"/><path fill="#247985" stroke="none" d="M0 -12 7 0 0 12Z"/></g>
 <linearGradient :id="uid + '-silk'" x1=".2" y1="0" x2=".7" y2="1"><stop stop-color="#fff3cb"/><stop offset=".36" stop-color="#e2e3d8"/><stop offset=".63" stop-color="#91adb1"/><stop offset="1" stop-color="#43556c"/></linearGradient>
 <linearGradient :id="uid + '-hide'" x2=".6" y2=".8"><stop stop-color="#cb8751"/><stop offset=".55" stop-color="#8d4e33"/><stop offset="1" stop-color="#53303a"/></linearGradient>
 <g :id="uid + '-arrow'" stroke="#182438" stroke-width="2">
  <path fill="#bd8c54" d="M-3 0 0 -8 3 0 3 259 -3 259Z"/>
  <path fill="#7ac0ba" d="M-2 16 -13 0 -11 44 -2 57ZM2 16 12 4 12 40 2 56Z"/>
  <path stroke="#fbcc88" d="M-10 15 -3 25M-10 25 -2 35M2 25 10 16M2 35 10 25M-3 61H3M-3 66H3"/>
 </g>
</defs>
<!-- Quiver feathers and windblown silver -->
<g stroke="#142033" stroke-width="3">
 <use :href="'#' + uid + '-arrow'" transform="translate(305 97) rotate(9)"/>
 <use :href="'#' + uid + '-arrow'" transform="translate(354 105) rotate(17)"/>
 <use :href="'#' + uid + '-arrow'" transform="translate(385 142) rotate(24)"/>
 <path :fill="'url(#' + uid + '-hide)'" d="M243 218 351 258 282 442 185 390Z"/>
 <path :fill="'url(#' + uid + '-gold)'" d="M231 236 237 209 362 251 350 280 326 266 302 271 281 251Z"/>
 <path :fill="'url(#' + uid + '-silk)'" d="M207 129C221 45 273 47 285 98 313 211 210 255 391 325Q340 321 305 303 351 339 368 338 254 375 194 232Z"/>
 <path stroke="#637c86" stroke-width="2" d="M248 80C315 105 215 231 330 302M253 89Q283 119 257 205T318 337M266 251Q288 320 350 337"/>
 <path stroke="#f0edcf" stroke-width="1.5" d="M240 85C310 4 295 154 277 188S297 319 394 298M245 178C222 285 288 351 365 345"/>
 <path :fill="'url(#' + uid + '-gold)'" d="M221 48 272 94 266 144 240 121Z"/>
 <path :fill="'url(#' + uid + '-teal)'" d="M225 50 277 34 257 69 245 72Z"/>
 <path :fill="'url(#' + uid + '-silk)'" d="M116 155C87 87 168 46 216 57 282 74 280 173 249 219L253 264 207 223Z"/>
 <!-- A scar from the first low tide -->
 <path :fill="'url(#' + uid + '-skin)'" d="M232 184 256 272 176 320 167 222Z"/>
 <path fill="#783633" stroke="none" d="M171 272 228 193 167 224Z"/>
 <path :fill="'url(#' + uid + '-skin)'" d="M130 112Q111 132 124 166L108 188 123 193 124 202 129 209 128 218 145 244Q154 251 178 240L215 209 223 191Q244 190 242 155 231 149 220 163L205 107 177 89Z"/>
 <path fill="#8b3d37" stroke="none" d="M158 247 195 210 217 176 220 189 209 208 178 239ZM131 157 125 168 112 187 132 188 139 182ZM216 181Q245 142 229 179Z"/>
 <path fill="#b1644d" stroke="none" d="M122 136 140 154 122 162ZM146 158 193 127 188 151 165 154 153 168ZM189 167 167 181 204 175 195 194Z"/>
 <path :fill="'url(#' + uid + '-hatch)'" stroke="none" d="M165 251 237 205 229 192 210 198 162 235ZM180 269 231 219 237 238Z"/>
 <path fill="#572428" stroke="none" d="M121 203 139 200 156 205 138 208 126 207Z"/>
 <path stroke="#481f2a" stroke-width="2" d="M124 205 156 205M131 216 144 214M130 190 137 188M225 172 235 166 228 178"/>
 <path fill="#263342" stroke-width="1.5" d="M143 155 152 144 189 132 197 135 157 150ZM133 152 118 137 119 146Z"/>
 <path fill="#ffeecc" stroke-width="1" d="M147 163Q164 148 180 153L166 162ZM123 156 134 163 124 163Z"/>
 <ellipse fill="#407e7d" cx="158" cy="158" rx="4" ry="5"/><ellipse fill="#398179" cx="126" cy="159" rx="2" ry="4"/>
 <path stroke-width="3.5" d="M147 163Q164 149 180 153L186 149M122 154 134 163"/>
 <path fill="#fdecc9" stroke="none" d="M155 157h3v2h-3ZM125 156h2v2h-2ZM147 175 175 166 160 175Z"/>
 <path stroke="#6a3230" stroke-width="1.4" d="M171 120 175 146M178 158 184 187M140 230 142 235M145 229 148 237M150 230 153 236M156 230 158 233"/>
 <path stroke="#ffd6a8" stroke-width="1.6" d="M173 120 177 147M180 158 186 186"/>
 <!-- Wind-swept fringe and temple braids -->
 <path :fill="'url(#' + uid + '-silk)'" d="M262 164Q274 120 249 84C197 13 112 74 83 47L93 69 70 64Q96 98 133 96 99 112 91 167L112 139Q96 169 96 193 119 130 163 115L142 140Q177 131 193 88L209 179 224 154Q235 160 235 141L245 169Z"/>
 <path fill="#f9f4d8" stroke="none" d="M91 63C134 76 191 27 236 77Q209 61 183 67L204 76Q153 62 108 82ZM117 109 181 78 149 99 161 97 106 128Z"/>
 <path stroke="#6b8890" stroke-width="1.8" d="M89 74Q107 84 160 70T241 85M105 84C160 93 180 42 248 104M102 145Q118 108 157 95M124 126Q162 108 181 83M162 124Q182 104 184 83M195 85 218 143M210 86Q233 102 238 136M221 87Q248 106 254 145"/>
 <path stroke="#f6e6bd" stroke-width="1.3" d="M81 88C109 113 177 32 226 67M98 156Q122 104 188 85M103 177Q96 141 159 109M199 83Q230 114 228 156M223 75Q268 127 260 170"/>
 <path :fill="'url(#' + uid + '-gold)'" d="M245 120 286 71 268 114 245 132 277 117 264 132 248 138 239 159 234 130Z"/>
 <use :href="'#' + uid + '-gem'" transform="translate(242 140) rotate(18) scale(.68)"/>
 <path stroke="#ffc875" stroke-width="2" d="M237 155 224 193Q221 213 234 204L240 167"/>
</g><!-- Brocade hood, harness and scaled arm guard -->
<g stroke="#121e2a" stroke-width="3">
 <path :fill="'url(#' + uid + '-teal)'" d="M77 503 81 352 132 305 180 283 251 246 331 326 370 508Z"/>
 <path :fill="'url(#' + uid + '-hide)'" :stroke="'url(#' + uid + '-gold)'" d="M79 380 148 344 223 428 176 504 74 504Z"/>
 <path fill="#152430" :stroke="'url(#' + uid + '-gold)'" d="M82 430 138 397 189 440 161 501H65Z"/>
 <path :fill="'url(#' + uid + '-teal)'" d="M94 327Q125 282 133 235L165 257 242 225 276 209Q272 253 347 313L270 411Q190 344 94 327Z"/>
 <path fill="#122c38" stroke="none" d="M140 248 169 276 250 232 213 265 270 245 221 283 285 265 161 310 139 284 164 289ZM128 323 199 312 158 331 213 326 197 349ZM277 389 211 321 259 332 288 306Z"/>
 <path :fill="'url(#' + uid + '-hatch)'" stroke="none" d="M140 270 180 308 165 329 134 332 114 321ZM305 277 343 316 278 402 206 350Z"/>
 <path stroke="#67a09c" stroke-width="2" d="M145 252 163 268 266 221M168 282 218 257M188 308 242 287M203 312 264 290M145 296 131 319M242 328 284 311"/>
 <path :stroke="'url(#' + uid + '-gold)'" stroke-width="3" d="M111 314 132 266 142 270 136 285 131 277M127 330 188 333 212 351 300 293M205 300 291 257 282 246 269 254 277 256"/>
 <path :fill="'url(#' + uid + '-hide)'" :stroke="'url(#' + uid + '-gold)'" d="M252 295 285 318Q177 448 113 511L65 501Z"/>
 <path stroke="#efc381" stroke-width="1.6" stroke-dasharray="3 5" d="M253 305 78 496M277 320 110 497"/>
 <use :href="'#' + uid + '-gem'" transform="translate(197 383) rotate(44) scale(1.2)"/>
 <path :fill="'url(#' + uid + '-teal)'" :stroke="'url(#' + uid + '-gold)'" d="M346 352 391 511H189Q171 401 263 348Z"/>
 <path fill="#132c3a" stroke="#e4b971" stroke-width="2" d="M182 463Q225 374 359 382L387 434 327 421 300 430 270 417ZM199 492Q293 418 376 454L392 476 291 470Z"/>
 <path :fill="'url(#' + uid + '-teal)'" :stroke="'url(#' + uid + '-gold)'" d="M219 405Q229 275 303 296 345 299 369 374L343 362 356 378 301 364 267 372 284 361Z"/>
 <path :fill="'url(#' + uid + '-gold)'" stroke-width="1.5" d="M251 363 280 313 294 345 323 322 317 346 343 359 299 354 281 340Z"/>
 <path stroke="#dfc287" stroke-width="1.5" d="M231 381Q247 294 310 308M264 450 281 431 299 439 313 434 328 442 340 433 378 444"/>
 <path stroke="#c9c281" stroke-width="1.5" d="M270 387Q310 373 347 389M273 395Q310 380 350 397M230 428 249 414 254 425 265 418M279 481 299 493 315 485 344 495 356 484 375 497"/>
 <!-- Recurved bow -->
 <path stroke="#ffe2a9" stroke-width="1.6" d="M42 83 137 506"/>
 <path :fill="'url(#' + uid + '-gold)'" d="M50 62C12 147 129 188 122 250Q111 302 59 372L59 391 28 435 11 430 29 369Q135 257 78 197C23 139 5 86 50 62Z"/>
 <path :fill="'url(#' + uid + '-teal)'" stroke-width="1.5" d="M31 112Q55 151 85 175T115 255Q107 215 81 189ZM109 264Q94 319 52 368L42 367Z"/>
 <path fill="#194452" :stroke="'url(#' + uid + '-gold)'" d="M19 375 65 392 21 511H0V424Z"/>
 <path stroke="#dcb87a" stroke-width="2" d="M16 392 57 408M11 405 52 421M6 418 47 434M1 431 42 447M0 446 37 460M0 461 32 473M0 476 27 486"/>
 <use :href="'#' + uid + '-gem'" transform="translate(46 370) rotate(20)"/>
</g>
</svg>
</template>
