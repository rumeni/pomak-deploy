import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Muscle } from './api'
import { muscleRegions } from './muscleRegions'
import './muscleMap.css'

type Side = 'front' | 'back'
type Figure = 'male' | 'female'
type Zone = { muscle: Muscle; path: string; fibers?: string; region?: string }

// One half of each illustration is reflected for bilateral muscle groups.
// Original stylized anatomical illustration, not a diagnostic diagram.
const front: Zone[] = [
  {muscle:'shoulders',region:'frontDelt',path:'M89 66 Q64 62 57 81 Q52 92 61 104 Q76 99 84 85 Z',fibers:'M65 76 Q65 90 62 99 M72 71 Q75 84 66 98 M80 69 Q82 78 74 91'},
  {muscle:'chest',region:'upper',path:'M90 68 Q106 64 121 77 L121 88 Q101 80 83 89 Z',fibers:'M89 73 Q108 71 118 80 M86 79 Q105 75 118 85'},
  {muscle:'chest',region:'middle',path:'M83 89 Q102 81 121 89 L121 103 Q101 108 80 98 Z',fibers:'M84 91 Q103 90 118 94 M83 95 Q103 99 118 98'},
  {muscle:'chest',region:'lower',path:'M80 98 Q100 108 121 103 L119 112 Q96 119 79 105 Z',fibers:'M84 104 Q102 113 117 108'},
  {muscle:'biceps',path:'M60 106 Q67 98 77 103 Q76 121 68 139 Q59 145 54 135 Q52 119 60 106 Z',fibers:'M62 109 Q57 124 59 136 M67 107 Q64 125 62 138 M72 107 Q70 124 66 134'},
  {muscle:'core',path:'M80 109 Q88 118 98 118 L99 142 Q91 152 90 164 Q88 176 91 183 L78 176 Q78 154 76 142 Z',fibers:'M82 119 L92 125 M81 130 L93 135 M81 142 L91 147 M82 155 L88 162'},
  {muscle:'core',path:'M100 117 Q110 119 121 114 L121 131 Q108 136 99 130 Z M99 133 Q110 138 121 134 L121 149 Q110 153 98 146 Z M98 149 Q109 155 121 152 L121 168 Q110 173 96 164 Z M96 167 Q108 175 121 171 L121 193 Q110 195 96 181 Z'},
  {muscle:'legs',region:'quads',path:'M89 185 Q79 195 79 214 Q76 243 89 267 Q96 275 100 261 Q97 225 111 198 Z',fibers:'M87 195 Q83 231 93 257 M94 193 Q89 231 96 260 M101 197 Q94 230 99 249'},
  {muscle:'legs',region:'quads',path:'M111 202 Q103 223 103 248 Q104 265 110 267 Q118 260 117 239 L120 208 Z',fibers:'M112 214 Q108 237 110 257 M115 216 L114 248'},
  {muscle:'legs',region:'adductors',path:'M120 211 Q116 231 118 250 L122 230 Z'},
  {muscle:'legs',region:'calves',path:'M93 281 Q83 294 89 318 L96 350 L101 350 Q103 329 101 307 Q102 293 98 282 Z',fibers:'M94 290 Q91 313 98 339 M98 293 L99 326'},
]
const back: Zone[] = [
  {muscle:'shoulders',region:'traps',path:'M105 51 Q104 64 84 69 L89 88 L121 108 L121 64 Z',fibers:'M106 58 L118 88 M98 65 L116 97 M92 71 L112 96'},
  {muscle:'shoulders',region:'rearDelt',path:'M84 70 Q65 63 57 82 Q52 95 62 104 Q74 99 89 87 Z',fibers:'M61 82 L65 98 M68 76 Q73 86 69 97 M77 73 L79 87'},
  {muscle:'back',region:'upperBack',path:'M88 90 Q100 95 121 109 L121 131 Q107 125 87 112 Z',fibers:'M91 96 L117 116 M91 102 L117 123'},
  {muscle:'back',region:'lats',path:'M83 103 Q92 118 116 135 L113 155 Q100 161 88 173 L78 143 Z',fibers:'M86 112 Q97 137 94 161 M91 116 Q109 140 102 158 M98 125 L110 146'},
  {muscle:'back',region:'lowerBack',path:'M117 133 L121 134 L121 181 L109 188 Q108 166 117 133 Z',fibers:'M118 145 L116 178'},
  {muscle:'triceps',path:'M61 105 Q69 99 77 104 Q76 125 65 141 Q56 146 53 136 Q54 116 61 105 Z',fibers:'M61 110 Q58 129 58 137 M68 106 Q66 124 62 138 M73 109 L68 128'},
  {muscle:'glutes',path:'M89 176 Q104 178 121 184 L121 205 Q114 224 98 214 Q81 207 82 194 Z',fibers:'M87 188 Q103 181 117 190 M85 195 Q104 189 117 197 M90 205 Q104 199 115 205'},
  {muscle:'legs',region:'hamstrings',path:'M84 212 Q95 220 104 219 Q101 239 101 266 Q92 277 88 261 Q80 241 84 212 Z',fibers:'M90 222 Q88 240 94 260 M96 223 L98 257'},
  {muscle:'legs',region:'hamstrings',path:'M107 219 L120 211 Q121 238 113 267 Q105 275 104 260 Z',fibers:'M110 224 L109 258 M116 224 L113 252'},
  {muscle:'legs',region:'calves',path:'M92 281 Q82 296 88 316 Q94 330 100 315 L100 292 Z M103 282 Q111 292 106 310 Q104 327 99 338 L98 321 Q103 303 103 282 Z',fibers:'M92 290 Q89 306 95 316 M105 292 L103 309'},
]
const body = 'M109 42 Q109 53 103 59 Q91 65 74 65 Q58 68 51 85 Q47 100 49 111 L42 143 Q36 154 33 170 L25 196 Q20 201 19 210 L21 220 L25 221 L28 211 L29 224 L33 223 L36 212 L40 216 L43 210 L42 198 L54 170 Q62 154 65 140 L76 114 Q73 145 79 163 L83 176 Q79 192 78 211 Q75 239 85 270 Q88 278 86 285 Q81 305 89 328 L95 353 L91 364 L80 371 Q77 377 85 379 L104 379 Q111 376 108 364 L105 351 Q111 316 108 296 Q107 285 110 276 Q119 250 121 228 L122 211 L124 211 L125 228 Q127 250 136 276 Q139 285 138 296 Q135 316 141 351 L138 364 Q135 376 142 379 L161 379 Q169 377 166 371 L155 364 L151 353 L157 328 Q165 305 160 285 Q158 278 161 270 Q171 239 168 211 Q167 192 163 176 L167 163 Q173 145 170 114 L181 140 Q184 154 192 170 L204 198 L203 210 L206 216 L210 212 L213 223 L217 224 L218 211 L221 221 L225 220 L227 210 Q226 201 221 196 L213 170 Q210 154 204 143 L197 111 Q199 100 195 85 Q188 68 172 65 Q155 65 143 59 Q137 53 137 42 Z'
const head = 'M105 21 Q105 4 123 3 Q141 4 141 21 L139 36 Q136 46 123 49 Q110 46 107 36 Z'
const crop: Partial<Record<Muscle, [number,number,number,number]>> = {
  chest:[48,48,150,92], shoulders:[44,43,158,92], back:[57,53,132,138], biceps:[33,74,180,110], triceps:[33,74,180,110], core:[67,99,112,112], glutes:[66,165,114,66], legs:[67,179,112,204],
}

function Anatomy({side,figure,muscle,region,zoom,onPick,onRegion}: {
  side:Side; figure:Figure; muscle:Muscle|''; region:string; zoom:boolean;
  onPick:(m:Muscle)=>void; onRegion:(r:string)=>void
}) {
  const {t}=useTranslation()
  const uid=useId().replace(/:/g,'')
  const zones=side==='front'?front:back
  const box=zoom&&muscle?crop[muscle]:undefined
  const viewBox=box?box.join(' '):'0 0 246 385'
  const paint=(active:boolean)=>'url(#'+uid+(active?'accent':'muscle')+')'
  return <svg key={viewBox+side+figure} className="muscle-map-figure" viewBox={viewBox} aria-label={t('anatomy.diagram')}>
    <defs>
      <linearGradient id={uid+'body'} x1="0" x2="1"><stop stopColor="#53565a"/><stop offset=".28" stopColor="#a4a5a4"/><stop offset=".48" stopColor="#62666a"/><stop offset=".72" stopColor="#9b9d9e"/><stop offset="1" stopColor="#42464a"/></linearGradient>
      <linearGradient id={uid+'muscle'} x1="0" y1="0" x2=".85" y2="1"><stop stopColor="#c7c6c2"/><stop offset=".28" stopColor="#8a8c8c"/><stop offset=".62" stopColor="#626568"/><stop offset="1" stopColor="#35393e"/></linearGradient>
      <linearGradient id={uid+'accent'} x1="0" y1="0" x2=".8" y2="1"><stop stopColor="#ffd1b2"/><stop offset=".35" stopColor="var(--color-accent)"/><stop offset="1" stopColor="#92340e"/></linearGradient>
    </defs>
    <g transform={figure==='female'?'translate(12 0) scale(.9 1)':undefined}>
      <path d={body} fill={'url(#'+uid+'body)'} stroke="#383b3e" strokeWidth=".8"/>
      <path d={head} fill={'url(#'+uid+'body)'} stroke="#383b3e"/>
      <path d={side==='front'?'M111 25 L119 24 M127 24 L135 25 M123 26 L121 34 L125 34 M118 39 Q123 41 128 39 M108 49 L118 63 M138 49 L128 63':'M110 44 Q123 53 136 44 M123 52 L123 180'} fill="none" stroke="#393d40" strokeWidth="1.4" opacity=".8"/>
      {[false,true].map(mirror=><g key={String(mirror)} transform={mirror?'translate(246 0) scale(-1 1)':undefined}>
        <path d="M51 143 Q47 166 35 193 L40 198 Q53 178 61 150 Z M43 166 L37 190 M48 151 L42 175 M90 270 Q96 278 103 269 L104 279 Q97 286 89 278 Z M100 336 L103 359" fill="none" stroke="#4b4e51" strokeWidth="1.3"/>
        {zones.map((z,i)=>{
          const active=muscle===z.muscle&&(!region||region===z.region)
          return <g key={i} role="button" tabIndex={mirror?-1:0} aria-hidden={mirror||undefined} aria-label={t('muscle.'+z.muscle)} aria-pressed={active}
            className="muscle-map-zone" onClick={()=>{if(zoom&&muscle===z.muscle&&z.region)onRegion(z.region);else onPick(z.muscle)}} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();if(zoom&&muscle===z.muscle&&z.region)onRegion(z.region);else onPick(z.muscle)}}}>
            <path d={z.path} fill={paint(active)} stroke={active?'var(--color-accent)':'#43474b'} strokeWidth=".8"/>
            {z.fibers&&<path d={z.fibers} stroke={active?'#ffe1cc':'#d7d7d3'} strokeWidth=".65" fill="none" opacity=".38" pointerEvents="none"/>}
          </g>
        })}
      </g>)}
    </g>
  </svg>
}

export function MuscleMap({muscle,region,onMuscle,onRegion,onShowResults}: {
  muscle:Muscle|''; region:string; onMuscle:(m:Muscle|'')=>void; onRegion:(r:string)=>void; onShowResults:()=>void
}) {
  const {t}=useTranslation()
  const [side,setSide]=useState<Side>('front')
  const [figure,setFigure]=useState<Figure>('male')
  const [zoom,setZoom]=useState(false)
  const regions=Object.keys(muscleRegions(muscle))
  const pick=(m:Muscle)=>{onMuscle(m);onRegion('');setZoom(true)}
  const pill=(active:boolean)=>'min-h-10 rounded-full px-3 text-sm font-semibold '+(active?'bg-accent text-white':'text-muted')
  return <section className="app-card mx-auto my-3 max-w-xl space-y-3" aria-label={t('anatomy.title')}>
    <div className="flex items-center justify-between gap-2"><h2 className="font-display text-xl">{zoom&&muscle?t('muscle.'+muscle):t('anatomy.title')}</h2>
      {zoom&&<button type="button" className="min-h-10 text-sm font-semibold text-ink underline" onClick={()=>{setZoom(false);onRegion('')}}>{t('anatomy.wholeBody')}</button>}</div>
    <p className="text-sm text-muted">{zoom?t('anatomy.emphasis'):t('anatomy.hint')}</p>
    {!zoom&&<div className="grid grid-cols-2 rounded-full bg-brand-soft p-1">
      {(['male','female'] as const).map(f=><button type="button" key={f} aria-pressed={figure===f} className={pill(figure===f)} onClick={()=>setFigure(f)}>{t('anatomy.'+f)}</button>)}
    </div>}
    <div className={'muscle-map-stage '+(zoom?'muscle-map-stage--zoom':'')}>
      <Anatomy side={side} figure={figure} muscle={muscle} region={region} zoom={zoom} onPick={pick} onRegion={r=>{if(regions.includes(r))onRegion(r)}}/>
    </div>
    <div className="grid grid-cols-2 rounded-full bg-brand-soft p-1">
      {(['front','back'] as const).map(s=><button type="button" key={s} aria-pressed={side===s} className={pill(side===s)} onClick={()=>{setSide(s);setZoom(false);onRegion('')}}>{t('anatomy.'+s)}</button>)}
    </div>
    {zoom&&muscle&&<div className="grid gap-2">
      {['',...regions].map(r=><button type="button" key={r} aria-pressed={region===r} onClick={()=>onRegion(r)} className={'min-h-11 rounded-xl border px-3 text-left text-sm font-semibold '+(region===r?'border-accent bg-brand-soft text-ink':'border-line bg-card text-ink')}>{r?t('anatomy.'+r):t('picker.all')+' · '+t('muscle.'+muscle)}</button>)}
      <button type="button" onClick={onShowResults} className="app-button min-h-12 bg-accent px-4 text-white">{t('anatomy.results')}</button>
    </div>}
    {!zoom&&<div className="flex flex-wrap gap-2">
      {(['chest','back','shoulders','biceps','triceps','legs','glutes','core'] as Muscle[]).map(m=><button key={m} type="button" onClick={()=>{setSide(['back','triceps','glutes'].includes(m)?'back':'front');pick(m)}} className="min-h-10 rounded-full border border-line px-3 text-sm font-medium">{t('muscle.'+m)}</button>)}
    </div>}
  </section>
}
