// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./api', () => ({
  useCoachDashboard: () => ({ data: { role: 'client', connection: null, archived: [], assignments: [] }, isLoading: false, isError: false }),
  useDisconnectCoach: () => ({ mutate: vi.fn(), isPending: false, error: null }),
  useUpdateCoachSharing: () => ({ mutate: vi.fn(), isPending: false, error: null }),
}))
vi.mock('../../lib/api', () => ({ errorMessage: () => 'x' }))
vi.mock('./directoryApi', () => ({ useMyRequests: () => ({ data: [] }) }))
vi.mock('./FindCoach', () => ({ CoachPreviewList: () => null }))
vi.mock('../schedule/MyBookingsCard', () => ({ MyBookingsCard: () => null }))
vi.mock('./MyCoachTasks', () => ({ GoalSuggestions: () => null, IntakeInvite: () => null, MyCheckinCard: () => null }))
vi.mock('./MyPlanCard', () => ({ MyPlanCard: () => null }))
vi.mock('../diary/coachPlan', () => ({ useCoachPlan: () => ({ data: undefined }) }))
vi.mock('./CoachMessages', () => ({ CoachMessages: () => null }))
// The camera itself is tested in qrScanner.test.tsx: here it "reads" a code when asked.
vi.mock('./QrScanner', () => ({
  QrScanner: ({ onCode, onClose, onTypeCode }: { onCode: (c: string) => void; onClose: () => void; onTypeCode: () => void }) => (
    <div data-testid="scanner">
      <button type="button" onClick={() => onCode('ABCD2345')}>read</button>
      <button type="button" onClick={onClose}>close</button>
      <button type="button" onClick={onTypeCode}>type</button>
    </div>
  ),
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const { CoachPage } = await import('./CoachPage')

let root: Root
let host: HTMLDivElement

function Where() {
  const location = useLocation()
  return <p data-testid="where">{location.pathname + location.search}</p>
}

async function open(path = '/trener') {
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/trener" element={<CoachPage />} />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>,
    )
  })
}

const button = (label: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.includes(label))!
const where = () => host.querySelector('[data-testid="where"]')?.textContent
const scanner = () => host.querySelector('[data-testid="scanner"]')

async function type(value: string) {
  const input = host.querySelector<HTMLInputElement>('#invite-code')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  return input
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe('Connect with a coach', () => {
  it('without a pending request, finding a coach comes first and the QR card after it', async () => {
    await open()
    const text = host.textContent ?? ''
    const find = text.indexOf('coachSpace.directory.findTitle')
    const join = text.indexOf('coachSpace.join.cardTitle')
    const why = text.indexOf('coachSpace.directory.whyTitle')
    expect(find).toBeGreaterThanOrEqual(0)
    expect(join).toBeGreaterThan(find)
    expect(why).toBeGreaterThan(join)
  })

  it('scanning opens the confirmation of that invitation', async () => {
    await open()
    expect(host.textContent).toContain('coachSpace.join.cardTitle')
    expect(scanner()).toBeNull()
    await act(async () => button('coachSpace.join.scan').click())
    expect(scanner()).not.toBeNull()
    await act(async () => button('read').click())
    expect(where()).toBe('/povezi/ABCD2345')
  })

  it('from the scanner the code can be typed instead', async () => {
    await open()
    await act(async () => button('coachSpace.join.scan').click())
    await act(async () => button('type').click())
    expect(scanner()).toBeNull()
    expect(host.querySelector('#invite-code')).not.toBeNull()
  })

  it('a typed code is shown in two halves and opens the confirmation', async () => {
    await open()
    await act(async () => button('coachSpace.join.enterCode').click())
    const next = button('coachSpace.join.next')
    expect(next.disabled).toBe(true)
    const input = await type('abcd2')
    expect(input.value).toBe('ABCD-2')
    expect(next.disabled).toBe(true)
    await type('ABCD-2345')
    expect(button('coachSpace.join.next').disabled).toBe(false)
    await act(async () => button('coachSpace.join.next').click())
    expect(where()).toBe('/povezi/ABCD2345')
  })

  it('a pasted link works as well', async () => {
    await open()
    await act(async () => button('coachSpace.join.enterCode').click())
    await type('https://pomak-web.vercel.app/povezi/ABCD2345')
    await act(async () => button('coachSpace.join.next').click())
    expect(where()).toBe('/povezi/ABCD2345')
  })

  it('"scan again" from a failed invitation opens the scanner', async () => {
    await open('/trener?povezi=skener')
    expect(scanner()).not.toBeNull()
  })

  it('"enter another code" opens the code field', async () => {
    await open('/trener?povezi=kod')
    expect(host.querySelector('#invite-code')).not.toBeNull()
  })

  it('links of older app versions still lead to the confirmation', async () => {
    await open('/trener?kod=ABCDEF0123456789')
    expect(where()).toBe('/povezi/ABCDEF0123456789')
  })
})
