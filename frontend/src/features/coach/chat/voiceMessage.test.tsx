// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const picture = vi.hoisted(() => ({ url: null as string | null }))
vi.mock('../pictures', () => ({ usePictureUrl: () => ({ url: picture.url, failed: false }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const { VoiceMessage } = await import('./VoiceMessage')
const file = { id: 'v', kind: 'voice' as const, name: '', size: 1, content_type: 'audio/mp4', duration_ms: 4000, waveform: [] }

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  picture.url = null
})
afterEach(() => vi.restoreAllMocks())

it('a voice message loaded after it was shown stops when the conversation is left', async () => {
  const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined)
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  await act(async () => root.render(<VoiceMessage file={file} />))
  expect(host.querySelector('audio')).toBeNull()
  picture.url = 'blob:voice'
  await act(async () => root.render(<VoiceMessage file={{ ...file }} />))
  const audio = host.querySelector('audio')
  expect(audio).not.toBeNull()
  pause.mockClear()
  await act(async () => root.unmount())
  expect(pause.mock.contexts).toContain(audio)
  host.remove()
})
