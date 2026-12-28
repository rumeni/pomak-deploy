import { Share } from '@capacitor/share'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { saveFile } from './saveFile'

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true } }))
vi.mock('@capacitor/filesystem', () => ({ Directory: { Cache: 'CACHE' }, Filesystem: { writeFile: vi.fn(async () => ({ uri: 'file:///x.csv' })) } }))
vi.mock('@capacitor/share', () => ({ Share: { share: vi.fn() } }))

const share = vi.mocked(Share.share)
const save = () => saveFile(new Blob(['a']), 'x.csv', 'X')

describe('saveFile in the app', () => {
  beforeEach(() => {
    share.mockReset()
    vi.stubGlobal('FileReader', class {
      result = 'data:text/csv;base64,YQ=='
      onload?: () => void
      readAsDataURL() { this.onload?.() }
    })
  })

  it('treats a closed share sheet as a choice, not a failure', async () => {
    share.mockRejectedValue(new Error('Share canceled'))
    await expect(save()).resolves.toBeUndefined()
  })

  it('still reports a real failure', async () => {
    share.mockRejectedValue(new Error('No app can open this'))
    await expect(save()).rejects.toThrow('No app')
  })
})
