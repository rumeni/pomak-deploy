import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router-dom'

import { Button, ScreenHeader, SelectField } from '../../components/ui'
import { useBackTo } from '../../lib/backNavigation'
import { useDebounced } from '../../lib/useDebounced'
import { MacroLine } from '../nutrition/MacroLine'
import { FOOD_CATEGORIES } from '../nutrition/categories'
import { MUSCLES } from '../training/labels'
import { useStudioList, type Kind, type StudioExercise, type StudioFood } from './api'
import { foodCategoryName } from './changeText'

const STATUSES = { food: ['published', 'draft', 'unverified', 'archived'], exercise: ['published', 'draft', 'archived'] }

/** All shared foods or exercises. The filters are in the address, so going back from an item keeps them. */
export function StudioListPage({ kind }: { kind: Kind }) {
  const { t, i18n } = useTranslation()
  const back = useBackTo('/studio')
  const [params, setParams] = useSearchParams()
  const q = params.get('q') ?? ''
  const status = STATUSES[kind].find((s) => s === params.get('status')) ?? 'published'
  const category = params.get('kategorija') ?? ''
  const list = useStudioList(kind, { q: useDebounced(q.trim()), status, category })
  const rows: (StudioFood | StudioExercise)[] = list.data?.pages.flatMap((page): (StudioFood | StudioExercise)[] => page.results) ?? []
  const base = kind === 'food' ? '/studio/namirnice' : '/studio/vezbe'
  const english = i18n.language.startsWith('en')

  const set = (name: string, value: string) => setParams((old) => {
    const next = new URLSearchParams(old)
    if (value) next.set(name, value)
    else next.delete(name)
    return next
  }, { replace: true })

  return (
    <div className="min-h-full pb-10">
      <ScreenHeader
        title={t(kind === 'food' ? 'studio.foods' : 'studio.exercises')}
        onBack={back}
        action={
          <Link to={`${base}/nova`} className="flex min-h-11 items-center rounded-xl px-3 font-semibold text-brand-dark active:bg-brand-soft">
            {t('studio.add')}
          </Link>
        }
      />
      <div className="mx-auto flex max-w-xl flex-col gap-3 p-4">
        <input
          type="search"
          value={q}
          onChange={(e) => set('q', e.target.value)}
          placeholder={t(kind === 'food' ? 'studio.searchFoods' : 'studio.searchExercises')}
          aria-label={t(kind === 'food' ? 'studio.searchFoods' : 'studio.searchExercises')}
          className="min-h-12 w-full rounded-xl border border-line bg-card px-4 text-base outline-none focus:border-brand"
        />
        <div className="grid grid-cols-2 gap-3">
          <SelectField label={t('studio.show')} name="status" value={status} onChange={(e) => set('status', e.target.value === 'published' ? '' : e.target.value)}>
            {STATUSES[kind].map((s) => <option key={s} value={s}>{t(`studio.filter.${s}`)}</option>)}
          </SelectField>
          <SelectField label={t(kind === 'food' ? 'studio.field.category' : 'studio.field.muscle')} name="category" value={category} onChange={(e) => set('kategorija', e.target.value)}>
            <option value="">{t('studio.all')}</option>
            {kind === 'food'
              ? [...FOOD_CATEGORIES.map(([key]) => key), 'none'].map((key) => <option key={key} value={key}>{foodCategoryName(key)}</option>)
              : MUSCLES.map((m) => <option key={m} value={m}>{t(`muscle.${m}`)}</option>)}
          </SelectField>
        </div>

        {list.isLoading && <p className="py-4 text-center text-muted">{t('common.loading')}</p>}
        {list.isError && (
          <div className="flex flex-col items-center gap-2 py-4 text-center">
            <p className="text-danger">{t('studio.loadFailed')}</p>
            <Button variant="secondary" size="sm" onClick={() => void list.refetch()}>{t('common.retry')}</Button>
          </div>
        )}
        {list.isSuccess && !rows.length && <p className="py-4 text-center text-muted">{t('studio.nothing')}</p>}
        {rows.length > 0 && (
          <ul className="flex flex-col rounded-2xl bg-card shadow-sm ring-1 ring-line/60">
            {rows.map((item) => (
              <li key={item.id} className="border-b border-line last:border-0">
                <Link to={`${base}/${item.id}`} className="flex min-h-16 flex-col justify-center px-4 py-2 active:bg-brand-soft">
                  <span className="font-medium">{(english && item.name_en) || item.name}</span>
                  <span className="text-sm text-muted">
                    {'kcal' in item ? (
                      <>{Math.round(Number(item.kcal))} {t('nutrition.kcal')} · <MacroLine protein={item.protein_g} carbs={item.carbs_g} fat={item.fat_g} /> · {foodCategoryName(item.category)}</>
                    ) : `${t(`muscle.${item.muscle}`)} · ${t(`equipment.${item.equipment}`)}`}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {list.hasNextPage && (
          <Button variant="secondary" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
            {list.isFetchingNextPage ? t('common.loading') : t('studio.more')}
          </Button>
        )}
      </div>
    </div>
  )
}
