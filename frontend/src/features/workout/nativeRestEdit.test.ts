import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../../lib/db'
import { setCurrentUserId } from '../../lib/currentUser'
import { startEmpty } from './model'
import { applyNativeRestEdit } from './nativeRestEdit'

const end = Date.parse('2026-12-22T12:01:00Z')
const workout = { ...startEmpty('Strength', new Date(end - 60_000)), id: 'a', rest: { endsAt: new Date(end).toISOString(), totalSeconds: 60 } }
beforeEach(async () => {
  await db.activeWorkout.clear()
  setCurrentUserId('user')
  await db.activeWorkout.put({ slot: 'user', ownerId: 'user', workout, revision: 3 })
})

describe('native rest edits', () => {
  it('extends and skips the exact saved rest and increments its revision', async () => {
    expect(await applyNativeRestEdit('user', 'user:a', end, end + 15_000)).toBe(true)
    expect(await db.activeWorkout.get('user')).toMatchObject({ revision: 4, workout: { name: 'Strength', rest: { endsAt: new Date(end + 15_000).toISOString(), totalSeconds: 60 } } })
    expect(await applyNativeRestEdit('user', 'user:a', end + 15_000, 0)).toBe(true)
    expect(await db.activeWorkout.get('user')).toMatchObject({ revision: 5, workout: { rest: null } })
  })
  it('shortens and then extends a rest without changing its total or workout', async () => {
    expect(await applyNativeRestEdit('user', 'user:a', end, end - 15_000)).toBe(true)
    expect(await db.activeWorkout.get('user')).toMatchObject({ revision: 4, workout: { rest: { endsAt: new Date(end - 15_000).toISOString(), totalSeconds: 60 } } })
    expect(await applyNativeRestEdit('user', 'user:a', end - 15_000, end)).toBe(true)
    expect(await db.activeWorkout.get('user')).toMatchObject({ revision: 5, workout: { rest: { endsAt: new Date(end).toISOString(), totalSeconds: 60 } } })
    expect(await applyNativeRestEdit('user', 'user:a', end - 15_000, 0)).toBe(false)
  })
  it('rejects an old rest, replacement, logout, and duplicate action', async () => {
    expect(await applyNativeRestEdit('user', 'user:b', end, 0)).toBe(false)
    expect(await applyNativeRestEdit('user', 'user:a', end - 1000, 0)).toBe(false)
    setCurrentUserId('other')
    expect(await applyNativeRestEdit('user', 'user:a', end, 0)).toBe(false)
    setCurrentUserId('user')
    expect(await applyNativeRestEdit('user', 'user:a', end, 0)).toBe(true)
    expect(await applyNativeRestEdit('user', 'user:a', end, 0)).toBe(false)
    expect(await db.activeWorkout.get('user')).toMatchObject({ revision: 4, workout: { rest: null } })
  })
})
