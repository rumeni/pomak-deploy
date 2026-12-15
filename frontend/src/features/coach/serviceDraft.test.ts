import { describe, expect, it } from 'vitest'

import { draftToInput, newDraft, toDraft } from './serviceDraft'

describe('the service form', () => {
  it('sends a typed "2.000" as two thousand, with the category defaults', () => {
    const result = draftToInput({ ...newDraft(), name: ' Personalni trening ', price: '2.000' })
    expect(result).toEqual({ input: expect.objectContaining({
      name: 'Personalni trening', category: 'individual', price_type: 'fixed', price: '2000', currency: 'RSD',
      billing_period: 'per_session', duration_minutes: 60, sessions_count: null, visible: true,
    }) })
  })

  it('on request sends no amount, whatever was typed', () => {
    const result = draftToInput({ ...newDraft(), name: 'X', price_type: 'on_request', price: '500' })
    expect('input' in result && result.input.price).toBeNull()
  })

  it('says what is missing', () => {
    expect(draftToInput({ ...newDraft(), price: '2000' })).toEqual({ error: 'coachSpace.pricing.errors.name' })
    expect(draftToInput({ ...newDraft(), name: 'X', price: '' })).toEqual({ error: 'coachSpace.pricing.errors.price' })
    expect(draftToInput({ ...newDraft(), name: 'X', price: '0' })).toEqual({ error: 'coachSpace.pricing.errors.price' })
    expect(draftToInput({ ...newDraft(), name: 'X', price: '1000', duration: '2' })).toEqual({ error: 'coachSpace.pricing.errors.duration' })
    expect(draftToInput({ ...newDraft('package'), name: 'X', price: '15000', sessions: '' })).toEqual({ error: 'coachSpace.pricing.errors.sessions' })
    expect(draftToInput({ ...newDraft('package'), name: 'X', price: '15000', sessions: '1' })).toEqual({ error: 'coachSpace.pricing.errors.sessions' })
  })

  it('a package starts with ten sessions per package; a monthly plan sends no length', () => {
    const pack = draftToInput({ ...newDraft('package'), name: 'Paket', price: '15.000' })
    expect('input' in pack && [pack.input.sessions_count, pack.input.billing_period]).toEqual([10, 'per_package'])
    const online = draftToInput({ ...newDraft('online_coaching'), name: 'Online', price: '49,90', currency: 'EUR', duration: '45' })
    expect('input' in online && [online.input.duration_minutes, online.input.price, online.input.currency]).toEqual([null, '49.9', 'EUR'])
  })

  it('an existing price comes back into the field the way it is typed', () => {
    const draft = toDraft({ id: 's', category: 'online_coaching', name: 'O', description: '', price_type: 'from', price: '49.90', currency: 'EUR',
      billing_period: 'monthly', duration_minutes: null, sessions_count: null, free_consultation: true, visible: false })
    expect([draft.price, draft.price_type, draft.visible, draft.free_consultation]).toEqual(['49,9', 'from', false, true])
    expect(draftToInput({ ...draft })).toEqual({ input: expect.objectContaining({ price: '49.9', visible: false }) })
  })

  it('an introductory offer goes with its last day; no offer, no date', () => {
    const base = { ...newDraft(), name: 'X', price: '2000' }
    const offered = draftToInput({ ...base, intro_offer: '  Prvi mesec −20%  ', intro_offer_until: '2027-01-31' })
    expect('input' in offered && [offered.input.intro_offer, offered.input.intro_offer_until]).toEqual(['Prvi mesec −20%', '2027-01-31'])
    const none = draftToInput({ ...base, intro_offer: '   ', intro_offer_until: '' })
    expect('input' in none && [none.input.intro_offer, none.input.intro_offer_until]).toEqual(['', null])
    expect(draftToInput({ ...base, intro_offer: 'x'.repeat(61) })).toEqual({ error: 'coachSpace.pricing.errors.introOffer' })
    // Clearing the text of a dated offer removes the offer (the hidden date goes with it).
    const cleared = draftToInput({ ...base, intro_offer: '', intro_offer_until: '2027-01-31' })
    expect('input' in cleared && [cleared.input.intro_offer, cleared.input.intro_offer_until]).toEqual(['', null])
  })

  it('an existing offer comes back into the form', () => {
    const draft = toDraft({ id: 's', category: 'individual', name: 'X', description: '', price_type: 'fixed', price: '2000.00', currency: 'RSD',
      billing_period: 'per_session', duration_minutes: 60, sessions_count: null, free_consultation: false, intro_offer: 'Prva proba gratis', intro_offer_until: null })
    expect([draft.intro_offer, draft.intro_offer_until]).toEqual(['Prva proba gratis', ''])
  })
})

