import { describe, expect, it } from 'vitest'
import { checkoutAddress, checkoutAddressReady } from '../../app/utils/checkout-presentation'
import type { CommerceAddress } from '#shared/types/private-commerce'
describe('checkout form projection',()=>{
  it('creates independent input fields from the existing Medusa address shape',()=>{
    const a=checkoutAddress(null), b=checkoutAddress(null)
    a.first_name='Changed'; expect(b.first_name).toBe('')
    const source={...a,address_1:'Street',city:'City',country_code:'ru',last_name:'Buyer'}
    const draft=checkoutAddress(source);draft.city='Other';expect(source.city).toBe('City')
    expect(Object.keys(draft).sort()).toEqual(['first_name','last_name','phone','company','address_1','address_2','city','province','postal_code','country_code'].sort())
  })
  it('allows optional fields and never treats an incomplete saved address as ready',()=>{
    expect(checkoutAddressReady(null)).toBe(false)
    expect(checkoutAddressReady(checkoutAddress())).toBe(false)
    const complete={...checkoutAddress(),first_name:'Test',last_name:'Buyer',address_1:'Street',city:'City',country_code:'ru'}
    expect(checkoutAddressReady(complete)).toBe(true)
    expect(checkoutAddressReady({...complete,city:' '} as CommerceAddress)).toBe(false)
  })
})
