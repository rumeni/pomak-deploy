import type { Muscle } from './api'

export type Side = 'front' | 'back'
export type Figure = 'male' | 'female'
export type Zone = { muscle: Muscle; region?: string; path: string }
export type Box = [number, number, number, number]

// Paths are traced against each actual illustration in its source crop coordinates.
// Mirror the left half around the individual figure's centerline.
const maleFront: Zone[] = [
  {muscle:'shoulders',region:'sideDelt',path:'M104 148 Q83 155 89 178 Q92 188 106 191 Q113 173 122 155 Z'},
  {muscle:'shoulders',region:'frontDelt',path:'M122 144 Q103 140 101 150 Q111 168 116 181 Q124 164 133 154 Z'},
  {muscle:'chest',region:'upper',path:'M134 145 Q158 139 193 151 L193 168 Q160 155 127 167 Z'},
  {muscle:'chest',region:'middle',path:'M127 167 Q158 155 193 168 L193 187 Q159 195 126 182 Z'},
  {muscle:'chest',region:'lower',path:'M126 182 Q155 196 193 187 L191 200 Q164 213 135 202 Z'},
  {muscle:'biceps',region:'flexion',path:'M104 194 Q117 183 128 192 Q129 215 111 245 Q100 253 91 245 Q89 226 104 194 Z'},
  {muscle:'biceps',region:'brachialis',path:'M90 251 Q98 248 109 247 Q105 277 85 320 L73 342 Q68 332 76 304 Z'},
  {muscle:'core',region:'upperAbs',path:'M164 210 Q179 201 193 211 L193 258 Q177 261 165 252 Z'},
  {muscle:'core',region:'lowerAbs',path:'M166 260 Q180 265 193 259 L193 319 Q175 316 166 302 Z'},
  {muscle:'core',region:'obliques',path:'M139 209 Q147 219 164 210 L165 260 L166 302 Q152 306 139 300 Q139 267 133 237 Z'},
  {muscle:'legs',region:'quads',path:'M139 323 Q121 339 117 377 Q112 416 126 465 Q139 482 150 466 Q170 425 171 365 Q155 347 139 323 Z'},
  {muscle:'legs',region:'adductors',path:'M173 361 Q184 374 188 377 Q183 420 159 460 Q165 420 173 361 Z'},
  {muscle:'legs',region:'calves',path:'M130 503 Q117 527 109 554 Q105 577 117 609 L119 647 L131 646 Q140 612 142 570 Q142 538 139 509 Z'},
]
const maleBack: Zone[] = [
  {muscle:'shoulders',region:'traps',path:'M180 93 Q178 112 145 130 Q168 146 194 202 L194 118 Z'},
  {muscle:'shoulders',region:'rearDelt',path:'M139 140 Q110 133 96 160 Q89 175 101 190 Q118 177 136 169 L152 151 Z'},
  {muscle:'back',region:'upperBack',path:'M137 169 Q156 151 171 153 L193 204 Q166 189 145 196 Q133 185 137 169 Z'},
  {muscle:'back',region:'lats',path:'M133 191 Q155 201 181 214 Q176 243 166 271 L151 298 Q145 266 132 237 Z'},
  {muscle:'back',region:'lowerBack',path:'M183 216 L193 211 L193 299 Q178 303 166 296 Q171 259 183 216 Z'},
  {muscle:'triceps',region:'pressing',path:'M105 193 Q117 181 128 189 Q126 220 112 245 Q103 253 92 244 Q91 221 105 193 Z'},
  {muscle:'triceps',region:'overhead',path:'M125 184 Q136 181 139 192 Q134 223 116 245 L111 234 Z'},
  {muscle:'glutes',region:'gluteMax',path:'M145 309 Q167 297 193 313 L193 353 Q179 377 150 369 Q134 359 137 335 Z'},
  {muscle:'glutes',region:'gluteMed',path:'M145 299 Q164 291 190 306 L193 313 Q164 301 145 323 L138 330 Z'},
  {muscle:'legs',region:'hamstrings',path:'M141 368 Q159 379 177 372 Q185 401 169 446 Q163 477 151 486 Q134 469 128 434 Q125 393 141 368 Z'},
  {muscle:'legs',region:'calves',path:'M145 499 Q128 511 119 547 Q113 575 134 596 Q147 592 153 574 Q160 598 171 582 Q177 553 163 515 Z'},
]
const femaleFront: Zone[] = [
  {muscle:'shoulders',region:'sideDelt',path:'M133 149 Q116 151 111 171 Q108 192 123 206 Q135 183 140 163 Z'},
  {muscle:'shoulders',region:'frontDelt',path:'M143 145 Q132 145 124 153 L138 180 Q146 166 153 155 Z'},
  {muscle:'chest',region:'upper',path:'M154 153 Q173 148 195 156 L195 174 Q171 173 147 183 Z'},
  {muscle:'chest',region:'middle',path:'M147 183 Q169 172 195 174 L195 198 Q166 205 144 195 Z'},
  {muscle:'chest',region:'lower',path:'M144 195 Q169 206 195 198 L195 222 Q167 232 147 222 Z'},
  {muscle:'biceps',region:'flexion',path:'M125 205 Q137 193 144 204 Q142 232 126 251 Q113 260 107 248 Z'},
  {muscle:'biceps',region:'brachialis',path:'M109 250 Q119 249 128 252 Q118 284 89 332 L75 351 Q72 341 80 314 Z'},
  {muscle:'core',region:'upperAbs',path:'M169 237 Q182 230 195 236 L195 276 Q181 278 169 270 Z'},
  {muscle:'core',region:'lowerAbs',path:'M168 275 Q183 281 195 276 L195 323 Q178 323 168 313 Z'},
  {muscle:'core',region:'obliques',path:'M147 240 L169 237 L168 274 L168 313 Q152 311 145 301 Q153 278 147 240 Z'},
  {muscle:'legs',region:'quads',path:'M145 326 Q129 345 126 378 Q120 424 137 469 Q151 487 162 465 Q175 414 175 363 Z'},
  {muscle:'legs',region:'adductors',path:'M176 363 Q185 375 192 382 Q186 421 164 470 Q169 414 176 363 Z'},
  {muscle:'legs',region:'calves',path:'M142 507 Q128 533 123 559 Q119 585 128 607 L131 648 L144 647 Q151 608 156 566 Q155 532 150 511 Z'},
]
const femaleBack: Zone[] = [
  {muscle:'shoulders',region:'traps',path:'M180 113 Q178 133 152 144 L194 168 L194 135 Z'},
  {muscle:'shoulders',region:'rearDelt',path:'M145 149 Q124 142 114 159 Q104 179 117 198 Q128 186 143 181 L157 163 Z'},
  {muscle:'back',region:'upperBack',path:'M144 181 Q160 165 175 165 L194 197 Q173 214 149 209 Q140 198 144 181 Z'},
  {muscle:'back',region:'lats',path:'M145 214 Q166 218 183 231 Q175 254 166 278 L147 299 Q153 270 145 244 Z'},
  {muscle:'back',region:'lowerBack',path:'M183 233 L194 229 L194 307 Q179 310 165 301 Q172 261 183 233 Z'},
  {muscle:'triceps',region:'pressing',path:'M118 197 Q130 186 138 198 Q134 224 120 248 Q111 257 103 248 Z'},
  {muscle:'triceps',region:'overhead',path:'M135 192 Q143 191 146 201 Q140 227 124 249 L120 237 Z'},
  {muscle:'glutes',region:'gluteMax',path:'M146 315 Q167 299 194 323 L194 362 Q179 390 151 382 Q132 372 134 346 Z'},
  {muscle:'glutes',region:'gluteMed',path:'M146 309 Q166 300 191 314 L194 323 Q165 312 145 334 L135 343 Z'},
  {muscle:'legs',region:'hamstrings',path:'M140 382 Q158 392 180 381 Q184 417 170 459 Q163 491 151 498 Q136 486 130 451 Q126 411 140 382 Z'},
  {muscle:'legs',region:'calves',path:'M145 510 Q130 526 122 552 Q119 585 137 606 Q150 600 155 585 Q163 602 172 586 Q177 555 162 521 Z'},
]

export const FIGURES = {
  male: {
    front: {height:710, center:194, zones:maleFront},
    back: {height:710, center:195, zones:maleBack},
  },
  female: {
    front: {height:730, center:196, zones:femaleFront},
    back: {height:730, center:195, zones:femaleBack},
  },
}

export const GROUPS: Muscle[] = ['chest','back','shoulders','biceps','triceps','core','legs','glutes']
export function sideForGroup(muscle: Muscle): Side {
  return ['back','triceps','glutes'].includes(muscle) ? 'back' : 'front'
}
export function sideForRegion(region: string, current: Side): Side {
  if (['hamstrings','lats','upperBack','lowerBack','rearDelt','traps','pressing','overhead','gluteMax','gluteMed'].includes(region)) return 'back'
  if (['calves'].includes(region)) return current
  return 'front'
}

const crops: Partial<Record<Muscle, Box>> = {
  chest:[75,110,240,145], shoulders:[55,85,280,175],
  back:[80,95,230,240], biceps:[35,155,320,230],
  triceps:[35,150,320,200], core:[105,195,180,155],
  legs:[90,305,210,365], glutes:[95,280,200,130],
}
export function figureBox(figure: Figure, side: Side, muscle: Muscle | ''): Box {
  const crop = muscle ? crops[muscle] : undefined
  return crop ? [...crop] : [0,0,390,FIGURES[figure][side].height]
}
