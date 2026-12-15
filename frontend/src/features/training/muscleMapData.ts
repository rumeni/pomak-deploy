import type { Muscle } from './api'

export type Side = 'front' | 'back'
export type Figure = 'male' | 'female'
export type Zone = { muscle: Muscle; region?: string; path: string; hitPadding?: number }
export type Box = [number, number, number, number]

// Cubic contours traced against the four HQ illustrations at 390px source width.
// Hit padding is independent of the painted contour; narrow neighboring regions use smaller padding.
// Mirror the left half around the individual figure's centerline.
const maleFront: Zone[] = [
  {muscle:'shoulders',region:'sideDelt',path:'M118 140 C102 140 92 153 91 169 C90 182 94 191 101 191 C106 181 111 174 116 165 C120 154 120 146 118 140 Z',hitPadding:5},
  {muscle:'shoulders',region:'frontDelt',path:'M122 141 C132 145 137 154 135 165 C130 174 122 184 111 190 C115 177 120 163 122 141 Z',hitPadding:5},
  {muscle:'chest',region:'upper',path:'M136 145 C151 143 172 145 189 151 Q192 156 191 163 C175 158 152 161 132 169 C131 159 133 151 136 145 Z',hitPadding:3},
  {muscle:'chest',region:'middle',path:'M132 171 C150 164 172 161 191 165 L191 184 C174 187 148 183 130 181 Q128 177 132 171 Z',hitPadding:3},
  {muscle:'chest',region:'lower',path:'M130 184 C150 187 175 190 191 187 Q190 200 177 203 C155 210 134 201 130 184 Z',hitPadding:3},
  {muscle:'biceps',region:'flexion',path:'M109 193 C119 187 130 190 132 200 C131 215 120 235 109 243 C101 250 93 245 93 233 C96 218 102 203 109 193 Z',hitPadding:5},
  {muscle:'biceps',region:'brachialis',path:'M92 248 C99 247 106 249 109 254 C102 275 94 299 79 319 Q72 326 69 322 C71 296 80 265 92 248 Z',hitPadding:5},
  {muscle:'core',region:'upperAbs',path:'M171 209 Q180 206 191 210 L191 249 Q180 253 166 246 C165 232 167 220 171 209 Z',hitPadding:5},
  {muscle:'core',region:'lowerAbs',path:'M167 252 Q178 256 191 251 L191 314 C183 318 173 311 168 298 Q165 278 167 252 Z',hitPadding:5},
  {muscle:'core',region:'obliques',path:'M138 209 C148 212 157 215 166 210 C161 231 160 251 164 272 L166 298 C155 304 143 299 140 287 C142 264 134 235 138 209 Z',hitPadding:5},
  {muscle:'legs',region:'quads',path:'M139 325 C126 338 119 364 117 390 C113 420 121 449 129 462 C134 472 145 471 151 457 C162 432 169 390 171 364 C160 348 148 334 139 325 Z',hitPadding:5},
  {muscle:'legs',region:'adductors',path:'M174 365 C181 372 186 379 185 392 C181 416 170 443 158 459 C163 431 169 391 174 365 Z',hitPadding:3},
  {muscle:'legs',region:'calves',path:'M150 520 C157 528 162 541 162 556 C162 572 157 588 150 600 C147 586 146 568 146 552 C146 538 147 527 150 520 Z',hitPadding:5},
  {muscle:'glutes',region:'gluteMed',path:'M146 300 C152 304 150 314 144 322 C139 329 134 335 129 341 C128 330 130 316 134 308 C137 302 141 299 146 300 Z',hitPadding:3},
]
const maleBack: Zone[] = [
  {muscle:'shoulders',region:'traps',path:'M180 89 C178 106 168 114 149 126 C154 132 165 140 175 152 C184 163 190 177 193 186 L193 98 Q187 96 180 89 Z',hitPadding:5},
  {muscle:'shoulders',region:'rearDelt',path:'M145 138 C131 131 113 136 101 148 C92 159 90 174 95 184 Q99 189 105 183 C116 172 126 161 140 154 Q147 148 145 138 Z',hitPadding:5},
  {muscle:'back',region:'upperBack',path:'M145 158 C153 145 165 150 174 162 C182 176 187 188 191 204 C186 218 181 225 174 233 C169 220 163 205 155 196 C143 198 131 193 126 181 Q134 169 145 158 Z',hitPadding:5},
  {muscle:'back',region:'lats',path:'M130 194 C140 200 150 200 159 200 C165 211 170 227 176 239 C167 255 158 270 150 282 C145 272 143 263 140 253 C132 237 128 216 130 194 Z',hitPadding:5},
  {muscle:'back',region:'lowerBack',path:'M178 240 C184 232 188 223 191 216 L191 296 C184 299 176 296 167 293 C169 273 174 255 178 240 Z',hitPadding:5},
  {muscle:'triceps',region:'pressing',path:'M96 187 Q103 184 108 186 C109 204 109 224 106 244 C100 250 91 250 85 245 C87 228 89 206 96 187 Z',hitPadding:5},
  {muscle:'triceps',region:'overhead',path:'M110 186 C117 182 123 183 125 190 C127 206 125 220 120 230 C116 240 112 248 107 251 C110 232 111 208 110 186 Z',hitPadding:3},
  {muscle:'glutes',region:'gluteMax',path:'M148 306 C161 298 180 302 190 314 C193 328 192 349 186 360 C175 372 155 373 140 364 C132 353 132 334 139 320 Q142 311 148 306 Z',hitPadding:5},
  {muscle:'glutes',region:'gluteMed',path:'M142 292 C150 287 162 287 170 292 C166 300 158 306 150 310 C145 314 141 320 138 326 C136 314 137 300 142 292 Z',hitPadding:3},
  {muscle:'legs',region:'hamstrings',path:'M140 374 C151 378 167 377 180 371 C179 397 172 424 163 452 C157 472 151 485 144 483 C133 476 125 447 122 420 C119 399 125 380 140 374 Z',hitPadding:5},
  {muscle:'legs',region:'calves',path:'M143 500 C132 508 123 529 119 550 C116 570 121 586 132 592 C141 594 147 581 151 569 C154 582 160 590 167 583 C174 568 169 541 160 520 Q153 505 143 500 Z',hitPadding:5},
]
const femaleFront: Zone[] = [
  {muscle:'shoulders',region:'sideDelt',path:'M135 149 C121 148 112 158 109 174 C107 186 111 198 119 204 C126 188 131 172 135 149 Z',hitPadding:5},
  {muscle:'shoulders',region:'frontDelt',path:'M140 148 C148 149 155 154 155 162 C148 178 140 189 130 195 C135 181 139 165 140 148 Z',hitPadding:5},
  {muscle:'chest',region:'upper',path:'M149 154 C161 157 169 174 191 184 L191 194 C175 193 158 186 143 182 C143 169 146 159 149 154 Z',hitPadding:3},
  {muscle:'chest',region:'middle',path:'M143 184 C160 189 174 195 191 196 L191 209 C175 211 157 211 142 204 Q140 195 143 184 Z',hitPadding:3},
  {muscle:'chest',region:'lower',path:'M142 207 C157 213 177 214 191 211 L191 226 C174 223 158 225 146 222 Q142 216 142 207 Z',hitPadding:3},
  {muscle:'biceps',region:'flexion',path:'M124 201 C130 195 139 197 141 205 C141 223 133 241 123 251 C116 257 109 252 109 243 C111 225 118 210 124 201 Z',hitPadding:5},
  {muscle:'biceps',region:'brachialis',path:'M109 252 Q119 247 125 254 C116 276 102 306 88 329 Q80 340 76 335 C80 310 91 276 109 252 Z',hitPadding:5},
  {muscle:'core',region:'upperAbs',path:'M171 235 C178 232 185 233 193 236 L193 273 Q184 279 170 272 C168 259 169 247 171 235 Z',hitPadding:5},
  {muscle:'core',region:'lowerAbs',path:'M170 277 Q182 280 193 277 L193 321 Q183 326 174 315 C171 303 168 291 170 277 Z',hitPadding:5},
  {muscle:'core',region:'obliques',path:'M149 235 C156 239 164 238 169 235 C165 251 164 269 167 289 L170 314 Q158 312 148 307 C148 290 151 279 151 266 Q150 249 149 235 Z',hitPadding:5},
  {muscle:'legs',region:'quads',path:'M145 323 C135 334 127 358 125 381 C120 411 127 444 138 468 C146 482 155 476 161 459 C171 426 176 390 174 363 C164 348 154 333 145 323 Z',hitPadding:5},
  {muscle:'legs',region:'adductors',path:'M176 366 C183 375 190 380 189 393 C184 419 174 446 165 466 C170 432 175 398 176 366 Z',hitPadding:3},
  {muscle:'legs',region:'calves',path:'M160 528 C166 537 171 552 171 568 C170 584 165 598 158 608 C155 594 154 576 154 560 C154 546 156 535 160 528 Z',hitPadding:5},
  {muscle:'glutes',region:'gluteMed',path:'M150 303 C155 308 152 316 147 322 C142 330 137 336 132 342 C131 330 133 318 137 310 C141 304 145 302 150 303 Z',hitPadding:3},
]
const femaleBack: Zone[] = [
  {muscle:'shoulders',region:'traps',path:'M178 109 C178 123 168 132 153 140 C166 150 180 160 192 168 L192 136 C185 130 180 119 178 109 Z',hitPadding:5},
  {muscle:'shoulders',region:'rearDelt',path:'M143 150 C129 143 116 149 109 161 C102 173 103 188 110 195 C119 185 130 175 143 169 Q149 159 143 150 Z',hitPadding:5},
  {muscle:'back',region:'upperBack',path:'M143 171 C154 158 169 166 176 177 C182 187 188 198 191 211 L174 229 Q164 216 153 213 C141 211 136 200 137 188 Q139 178 143 171 Z',hitPadding:5},
  {muscle:'back',region:'lats',path:'M145 222 C157 224 166 225 174 231 L179 242 C170 260 161 279 153 295 C148 288 148 275 150 264 C149 252 144 237 145 222 Z',hitPadding:5},
  {muscle:'back',region:'lowerBack',path:'M180 244 C186 233 189 225 192 219 L192 302 Q179 307 165 300 C169 283 175 259 180 244 Z',hitPadding:5},
  {muscle:'triceps',region:'pressing',path:'M112 195 Q117 191 122 192 C123 210 123 232 120 252 C113 258 105 258 100 252 C102 234 105 212 112 195 Z',hitPadding:5},
  {muscle:'triceps',region:'overhead',path:'M124 192 C130 188 135 191 136 198 C137 214 135 230 131 242 C128 251 124 257 121 258 C124 238 125 214 124 192 Z',hitPadding:3},
  {muscle:'glutes',region:'gluteMax',path:'M146 319 C161 310 183 313 191 328 C194 347 191 367 182 378 C170 389 148 388 135 379 C127 365 129 343 137 329 Q141 323 146 319 Z',hitPadding:5},
  {muscle:'glutes',region:'gluteMed',path:'M143 300 C151 295 163 295 171 300 C167 308 159 313 151 317 C146 321 141 326 137 332 C135 320 137 308 143 300 Z',hitPadding:3},
  {muscle:'legs',region:'hamstrings',path:'M140 391 C153 395 169 394 179 387 C179 417 171 446 162 473 C157 489 149 502 143 497 C130 484 125 459 123 432 C122 411 129 396 140 391 Z',hitPadding:5},
  {muscle:'legs',region:'calves',path:'M143 510 C132 523 123 541 120 563 C117 582 124 600 135 605 C145 608 151 594 154 583 C159 595 166 601 172 588 C176 568 169 541 161 524 Q152 510 143 510 Z',hitPadding:5},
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
/** Groups without a place on the body: their exercises open right away. */
export const WHOLE_BODY_GROUPS: Muscle[] = ['full_body','cardio']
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
