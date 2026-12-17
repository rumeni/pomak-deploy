import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, ScreenHeader } from '../../components/ui'
import type { Muscle } from './api'
import { FIGURES, GROUPS, WHOLE_BODY_GROUPS, figureBox, sideForGroup, sideForRegion, type Figure, type Side, type Zone } from './muscleMapData'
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

/** What the person sees and has chosen on the map; kept by the picker, so going back finds it as it was. */
export interface MapView { figure: Figure; side: Side; muscle: Muscle | ''; region: string }

/** The whole body, or (`zoom`) one muscle group with its parts. */
export function MuscleMap({view,zoom,title,onChange,onPick,onBack,onResults,footer,search}: {
  view: MapView; zoom: boolean
  /** Title of the whole-body screen. */
  title: string
  onChange: (view: MapView) => void
  /** A muscle group was chosen on the whole body. */
  onPick: (view: MapView) => void
  onBack: () => void
  onResults: () => void
  /** Exercises already chosen, if any. */
  footer?: ReactNode
  /** A search over every exercise, above the whole body, for someone who already knows the name. */
  search?: ReactNode
}) {
  const {t}=useTranslation()
  const {figure,side,muscle,region}=view
  const regions=Object.keys(muscleRegions(muscle))
  const pick=(m:Muscle,s:Side=side)=>onPick({figure,side:s,muscle:m,region:''})
  const chooseRegion=(r:string)=>{
    if(r&&!regions.includes(r))return
    onChange({...view,region:r,side:r?sideForRegion(r,side):side})
  }
  const pill=(active:boolean)=>'min-h-11 rounded-full px-3 text-sm font-semibold '+(active?'bg-accent text-white':'text-muted')
  return <div className="muscle-browser">
    <ScreenHeader title={zoom&&muscle?t('muscle.'+muscle):title} onBack={onBack}/>
    <main className="muscle-browser-main">
      {!zoom&&search}
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-2xl">{zoom?t('anatomy.area'):t('anatomy.title')}</h2>
          <p className="mt-1 text-sm text-muted">{zoom?t('anatomy.emphasis'):t('anatomy.hint')}</p>
        </div>
        {zoom&&<button type="button" className="min-h-11 shrink-0 text-sm font-semibold text-ink underline" onClick={onBack}>{t('anatomy.wholeBody')}</button>}
      </div>
      {!zoom&&<div className="grid grid-cols-2 rounded-full bg-brand-soft p-1">
        {(['male','female'] as const).map(f=><button type="button" key={f} aria-pressed={figure===f} className={pill(figure===f)} onClick={()=>onChange({...view,figure:f})}>{t('anatomy.'+f)}</button>)}
      </div>}
      <div className={'muscle-map-stage'+(zoom?' muscle-map-stage--zoom':'')}>
        <Anatomy figure={figure} side={side} muscle={muscle} region={region} zoom={zoom} onPick={m=>pick(m)} onRegion={chooseRegion}/>
        <span className="muscle-map-caption">{t('anatomy.'+figure)} · {t('anatomy.'+side)}</span>
      </div>
      {!zoom&&<div className="grid grid-cols-2 rounded-full bg-brand-soft p-1">
        {(['front','back'] as const).map(s=><button type="button" key={s} aria-pressed={side===s} className={pill(side===s)} onClick={()=>onChange({...view,side:s})}>{t('anatomy.'+s)}</button>)}
      </div>}
      {zoom&&muscle?<div className="grid gap-2">
        {['',...regions].map(r=><button type="button" key={r} aria-pressed={region===r} onClick={()=>chooseRegion(r)}
          className={'flex min-h-12 items-center justify-between rounded-xl border px-4 text-left text-sm font-semibold '+(region===r?'border-accent bg-brand-soft text-ink':'border-line bg-card text-ink')}>
          <span>{r?t('anatomy.'+r):t('picker.all')+' · '+t('muscle.'+muscle)}</span>
          <span aria-hidden="true" className={region===r?'text-accent':'text-muted'}>{region===r?'●':'○'}</span>
        </button>)}
      </div>:<div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[...GROUPS,...WHOLE_BODY_GROUPS].map(m=><button key={m} type="button" onClick={()=>pick(m,sideForGroup(m))} className={'min-h-11 rounded-xl border px-3 text-sm font-semibold '+(muscle===m?'border-accent bg-brand-soft':'border-line bg-card')}>{t('muscle.'+m)}</button>)}
      </div>}
    </main>
    {(zoom||footer)&&<div className="muscle-browser-footer">
      {zoom&&<Button className="w-full" onClick={onResults}>{t('anatomy.results')}</Button>}
      {footer}
    </div>}
  </div>
}
