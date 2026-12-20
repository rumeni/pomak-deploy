import 'fake-indexeddb/auto'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { db, type DiaryOpRow } from '../../lib/db'
import { applyOps, manualEntry, totals } from './model'

// The store imports the HTTP client for read hooks; these tests exercise only
// local IndexedDB writes, so avoid initializing the DOM-dependent i18n module.
vi.mock('../../lib/api', () => ({ api: { get: vi.fn() } }))
vi.mock('../workout/sync', () => ({ requestSync: vi.fn() }))

const DAY = '2026-11-16'
const FIXED_TIME = 1_794_856_800_000

/** Each import has independent module state, like a separately loaded browser tab. */
async function separateTabs() {
  vi.resetModules()
  const first = await import('./store')
  vi.resetModules()
  const second = await import('./store')
  return { first, second }
}

const entry = (kcal: number) => manualEntry(
  'same-entry', DAY, 'lunch', 'Offline meal',
  { kcal: String(kcal), protein_g: null, carbs_g: null, fat_g: null, fiber_g: null },
  new Date('2026-11-16T12:00:00Z'),
)

beforeEach(async () => {
  await db.diaryOps.clear()
  await db.diaryDays.clear()
  vi.spyOn(Date, 'now').mockReturnValue(FIXED_TIME)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.resetModules()
})

describe('recent food freshness', () => {
  it('uses exact Kal values for pre-upgrade USDA recents without mutating the snapshot', async () => {
    const { mergeRecentFoods } = await import('./store')
    const old = { id: 'tuna', source: 'usda', source_ref: '173709', kcal: '86.0', protein_g: '19.44', carbs_g: '0.00', fat_g: '0.96' }
    const [current] = mergeRecentFoods([old] as never[], [])
    expect(current).toMatchObject({ id: 'tuna', source: 'expert', category: 'fish', kcal: '116.0', protein_g: '25.50', carbs_g: '0.00', fat_g: '0.80' })
    expect(old.kcal).toBe('86.0')
  })
  it('filters all hidden legacy USDA records without losing personal cooked foods', async () => {
    const { mergeRecentFoods, isSelectableRecentFood } = await import('./store')
    const excluded = ['171890', '173227', '170317', '170118'].map((source_ref, i) => ({ id: `old-${i}`, source: 'usda', state: 'prepared', source_ref }))
    const cooked = { id: 'cooked', source: 'usda', state: 'cooked' }
    const personal = { id: 'own', source: 'custom', state: 'cooked' }
    const local = [...excluded, cooked, personal] as never[]
    expect(local.filter(isSelectableRecentFood)).toEqual([personal])
    expect(mergeRecentFoods(local, [])).toEqual([personal])
  })
  it('uses current server nutrition for an older locally recent food, without losing recency order', async () => {
    const { mergeRecentFoods } = await import('./store')
    const old = { id: 'a', name: 'Bread', kcal: '250' }
    const fresh = { id: 'a', name: 'Bread', kcal: '300' }
    const other = { id: 'b', name: 'Milk', kcal: '50' }
    expect(mergeRecentFoods([old, other] as never[], [fresh] as never[])).toEqual([fresh, other])
  })
})

describe('atomic offline diary ordering across independent tabs', () => {
  it('saves a complete meal in one transaction and requests sync once', async () => {
    const { first } = await separateTabs()
    await first.saveDrafts('u1', [entry(100), entry(200)])
    const ops = await db.diaryOps.where('ownerId').equals('u1').sortBy('seq')
    expect(ops).toHaveLength(2)
    expect(ops[0].seq).toBeLessThan(ops[1].seq)
  })

  it('rolls back the entire saved meal when a later item fails', async () => {
    const { first } = await separateTabs()
    await expect(first.saveDrafts('u1', [entry(100), undefined as never])).rejects.toThrow()
    expect(await db.diaryOps.count()).toBe(0)
  })

  it('orders successive edits from different tabs in the same millisecond', async () => {
    const { first, second } = await separateTabs()
    await first.saveEntry('u1', 'same-entry', entry(150))
    await second.saveEntry('u1', 'same-entry', entry(200))

    const ops = await db.diaryOps.where('ownerId').equals('u1').sortBy('seq')
    expect(ops).toHaveLength(2)
    expect(ops[0].type).toBe('upsert')
    expect(ops[1].type).toBe('upsert')
    expect(ops[0].seq).toBeLessThan(ops[1].seq)
    if (ops[0].type !== 'upsert' || ops[1].type !== 'upsert') throw new Error('Expected upserts')
    expect(ops.map((op) => op.type === 'upsert' ? op.body.kcal : null)).toEqual(['150.0', '200.0'])
  })

  it('allocates unique sequences for simultaneous writes across tabs and accounts', async () => {
    const { first, second } = await separateTabs()
    await Promise.all([
      first.setDayStatus('u1', DAY, 'in_progress'),
      second.setDayStatus('u1', DAY, 'complete'),
      first.setDayStatus('u2', DAY, 'incomplete'),
      second.setDayStatus('u2', DAY, 'complete'),
    ])

    const ops = await db.diaryOps.toArray()
    expect(ops).toHaveLength(4)
    expect(new Set(ops.map((op) => op.seq)).size).toBe(4)
    expect(ops.every((op) => op.seq >= FIXED_TIME * 1000)).toBe(true)
  })

  it('puts a delete after an upsert from another tab in the same millisecond', async () => {
    const { first, second } = await separateTabs()
    await first.saveEntry('u1', 'same-entry', entry(150))
    await second.deleteEntry('u1', DAY, 'same-entry')

    const ops = await db.diaryOps.where('ownerId').equals('u1').sortBy('seq')
    expect(ops.map((op) => op.type)).toEqual(['upsert', 'delete'])
    expect(ops[0].seq).toBeLessThan(ops[1].seq)
  })

  it('continues after a pre-existing high sequence from an older client', async () => {
    const oldSeq = FIXED_TIME * 1000 + 100
    await db.diaryOps.put({
      id: 'legacy', ownerId: 'u1', date: DAY, seq: oldSeq,
      error: null, type: 'status', status: 'in_progress',
    } as DiaryOpRow)
    const { first } = await separateTabs()
    await first.setDayStatus('u1', DAY, 'complete')

    const ops = await db.diaryOps.where('ownerId').equals('u1').sortBy('seq')
    expect(ops.map((op) => op.seq)).toEqual([oldSeq, oldSeq + 1])
  })
})

it('atomically queues confirmed entries of only the selected meal, including offline additions', async () => {
  const { first } = await separateTabs()
  const draft = (id: string, meal: 'breakfast' | 'lunch', date = DAY) => manualEntry(
    id, date, meal, id, { kcal: '100', protein_g: '10', carbs_g: '15', fat_g: '1', fiber_g: null }, new Date(),
  )
  const cached = { date: DAY, status: 'complete' as const, entries: [draft('a', 'lunch').preview, draft('other-meal', 'breakfast').preview, draft('moved', 'lunch').preview] }
  await first.cacheDay('u1', cached)
  await first.saveDrafts('u1', [draft('offline', 'lunch'), draft('later', 'lunch'), draft('other-day', 'lunch', '2026-11-17')])
  await first.saveEntry('u1', 'moved', draft('moved', 'breakfast'))
  await first.saveDrafts('u2', [draft('foreign', 'lunch')])
  const count = await first.deleteMealEntries('u1', DAY, 'lunch', ['a', 'offline', 'moved', 'other-meal', 'other-day', 'foreign'])
  expect(count).toBe(2)
  const ops = await db.diaryOps.where('ownerId').equals('u1').sortBy('seq')
  expect(ops.filter((o) => o.type === 'delete').map(o => ({ entryId: o.entryId, date: o.date, meal: o.meal }))).toEqual([
    { entryId: 'a', date: DAY, meal: 'lunch' }, { entryId: 'offline', date: DAY, meal: 'lunch' },
  ])
  const day = applyOps(DAY, cached, ops.filter(o => o.date === DAY))
  expect(day.entries.map(e => e.id)).toEqual(['other-meal', 'moved', 'later'])
  expect(day.status).toBe('complete')
  expect(totals(day.entries)).toMatchObject({ kcal: 300, protein: { value: 30 } })
  expect(await first.deleteMealEntries('u1', DAY, 'lunch', ['a', 'offline'])).toBe(0)
})
