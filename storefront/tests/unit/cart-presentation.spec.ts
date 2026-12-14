import { describe, expect, it } from 'vitest'
import { cartItemCount, cartQuantity, cartErrorMessage } from '../../app/utils/cart-presentation'
import type { CartItem } from '#shared/types/private-commerce'
describe('cart display logic',()=>{
  it('counts backend units, not lines; no amount calculations',()=>{
    expect(cartItemCount(undefined)).toBe(0)
    expect(cartItemCount([{quantity:2},{quantity:3}] as CartItem[])).toBe(5)
  })
  it('validates whole positive quantities without changing them silently',()=>{
    for(const input of ['',' ','0','-1','1.5','NaN','Infinity','9007199254740992'])expect(cartQuantity(input)).toBeNull()
    expect(cartQuantity('2')).toBe(2)
  })
  it('maps stock/variant/conflict failures without exposing identifiers or raw backend messages',()=>{
    expect(cartErrorMessage({message:'Not enough inventory cart_secret'})).toContain('количество')
    expect(cartErrorMessage({message:'variant_private',statusCode:404})).toContain('недоступен')
    expect(cartErrorMessage({message:'locked',statusCode:409})).toContain('изменилась')
    expect(cartErrorMessage({message:'Secret cause cart_private',statusCode:503})).not.toContain('private')
  })
})
