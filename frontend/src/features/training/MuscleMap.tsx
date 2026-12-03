import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, ScreenHeader } from '../../components/ui'
import type { Muscle } from './api'
import { FIGURES, GROUPS, figureBox, sideForGroup, sideForRegion, type Figure, type Side, type Zone } from './muscleMapData'
import { muscleRegions } from './muscleRegions'
import './muscleMap.css'

function Anatomy({figure,side,muscle,region,zoom,onPick,onRegion}: {
  figure: Figure; side: Side; muscle: Muscle | ''; region: string; zoom: boolean
  onPick: (m: Muscle) => void; onRegion: (r: string) => void
}) {
  const {t} = useTranslation()
  const {height,center,zones} = FIGURES[figure][side]
  const view = figureBox(figure,side,zoom?muscle:'').join(' ')
  const image = '/anatomy/'+figure+'-'+side+'.webp'
  return <svg key={figure+side+view} className="muscle-map-figure" viewBox={view} aria-label={t('anatomy.diagram')}>
    <image href={image} x="0" y="0" width="390" height={height} preserveAspectRatio="none" />
    {zones.filter(z=>!zoom||z.muscle===muscle).map((z:Zone,i)=>{
      const active=muscle===z.muscle&&(!region||region===z.region)
      const pick=()=>{if(zoom&&z.region)onRegion(z.region);else onPick(z.muscle)}
      const label=z.region&&zoom?t('anatomy.'+z.region):t('muscle.'+z.muscle)
      const mirror='translate('+center*2+' 0) scale(-1 1)'
      return <g key={i} role="button" tabIndex={0} aria-label={label} aria-pressed={active}
        className={'muscle-map-zone'+(active?' is-selected':'')} onClick={pick}
        onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();pick()}}}>
        <path className="muscle-map-hit" d={z.path} strokeWidth={(z.hitPadding??5)*2} aria-hidden="true"/>
        <path className="muscle-map-hit" d={z.path} strokeWidth={(z.hitPadding??5)*2} transform={mirror} aria-hidden="true"/>
        <path className="muscle-map-paint" d={z.path} aria-hidden="true"/>
        <path className="muscle-map-paint" d={z.path} transform={mirror} aria-hidden="true"/>
      </g>
    })}
  </svg>
}

export function MuscleMap({initialMuscle,initialRegion,onClose,onApply}: {
  initialMuscle: Muscle | ''; initialRegion: string
  onClose: () => void; onApply: (muscle: Muscle, region: string) => void
}) {
  const {t}=useTranslation()
  const [figure,setFigure]=useState<Figure>('male')
  const [side,setSide]=useState<Side>(initialMuscle?sideForGroup(initialMuscle):'front')
  const [muscle,setMuscle]=useState<Muscle|''>(initialMuscle)
  const [region,setRegion]=useState(initialRegion)
  const [zoom,setZoom]=useState(false)
  const regions=Object.keys(muscleRegions(muscle))
  const pick=(m:Muscle)=>{setMuscle(m);setRegion('');setZoom(true)}
  const chooseRegion=(r:string)=>{
    if(r&&!regions.includes(r))return
    setRegion(r)
    if(r)setSide(sideForRegion(r,side))
  }
  const goBack=()=>{if(zoom){setZoom(false);setRegion('')}else onClose()}
  const pill=(active:boolean)=>'min-h-11 rounded-full px-3 text-sm font-semibold '+(active?'bg-accent text-white':'text-muted')
  return <div className="muscle-browser">
    <ScreenHeader title={zoom&&muscle?t('muscle.'+muscle):t('anatomy.title')} onBack={goBack}/>
    <main className="muscle-browser-main">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-2xl uppercase">{zoom&&muscle?t('anatomy.area'):t('anatomy.title')}</h2>
          <p className="mt-1 text-sm text-muted">{zoom?t('anatomy.emphasis'):t('anatomy.hint')}</p>
        </div>
        {zoom&&<button type="button" className="min-h-11 shrink-0 text-sm font-semibold text-ink underline" onClick={goBack}>{t('anatomy.wholeBody')}</button>}
      </div>
      {!zoom&&<div className="grid grid-cols-2 rounded-full bg-brand-soft p-1">
        {(['male','female'] as const).map(f=><button type="button" key={f} aria-pressed={figure===f} className={pill(figure===f)} onClick={()=>setFigure(f)}>{t('anatomy.'+f)}</button>)}
      </div>}
      <div className={'muscle-map-stage'+(zoom?' muscle-map-stage--zoom':'')}>
        <Anatomy figure={figure} side={side} muscle={muscle} region={region} zoom={zoom} onPick={pick} onRegion={chooseRegion}/>
        <span className="muscle-map-caption">{t('anatomy.'+figure)} · {t('anatomy.'+side)}</span>
      </div>
      {!zoom&&<div className="grid grid-cols-2 rounded-full bg-brand-soft p-1">
        {(['front','back'] as const).map(s=><button type="button" key={s} aria-pressed={side===s} className={pill(side===s)} onClick={()=>setSide(s)}>{t('anatomy.'+s)}</button>)}
      </div>}
      {zoom&&muscle?<div className="grid gap-2">
        {['',...regions].map(r=><button type="button" key={r} aria-pressed={region===r} onClick={()=>chooseRegion(r)}
          className={'flex min-h-12 items-center justify-between rounded-xl border px-4 text-left text-sm font-semibold '+(region===r?'border-accent bg-brand-soft text-ink':'border-line bg-card text-ink')}>
          <span>{r?t('anatomy.'+r):t('picker.all')+' · '+t('muscle.'+muscle)}</span>
          <span aria-hidden="true" className={region===r?'text-accent':'text-muted'}>{region===r?'●':'○'}</span>
        </button>)}
      </div>:<div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {GROUPS.map(m=><button key={m} type="button" onClick={()=>{setSide(sideForGroup(m));pick(m)}} className={'min-h-11 rounded-xl border px-3 text-sm font-semibold '+(muscle===m?'border-accent bg-brand-soft':'border-line bg-card')}>{t('muscle.'+m)}</button>)}
      </div>}
    </main>
    {zoom&&muscle&&<div className="muscle-browser-footer">
      <Button className="w-full" onClick={()=>onApply(muscle,region)}>{t('anatomy.results')}</Button>
    </div>}
  </div>
}
