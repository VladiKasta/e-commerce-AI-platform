import { beforeAll, describe, expect, it } from 'vitest'
let pagination: typeof import('../../../backend/src/utils/catalog-pagination').catalogPagination
beforeAll(async()=>{ pagination=(await import(`${process.env.BACKEND_SRC_DIR ?? '/server/repo/backend/src'}/utils/catalog-pagination`)).catalogPagination })
describe('exact count versus reachable catalog/search pages',()=>{
  it('preserves11100 exact matches but exposes only5000 reachable',()=>{
    expect(pagination(11100,12,0,12,5000)).toEqual({total:11100,accessibleTotal:5000,limit:12,offset:0,hasMore:true})
    expect(Math.ceil(pagination(11100,12,0,12,5000).accessibleTotal!/12)).toBe(417)
  })
  it('ends on page417 and never promises more after an empty out-of-window page',()=>{
    expect(pagination(11100,12,4992,8,5000).hasMore).toBe(false)
    expect(pagination(11100,12,5004,0,5000).hasMore).toBe(false)
  })
  it('handles empty/small/free-size windows and the existing API offset bound',()=>{
    expect(pagination(0,12,0,0,5000)).toMatchObject({total:0,accessibleTotal:0,hasMore:false})
    expect(pagination(25,24,24,1,5000)).toMatchObject({accessibleTotal:25,hasMore:false})
    expect(Math.ceil(pagination(11100,24,0,24,5000).accessibleTotal!/24)).toBe(209)
    expect(Math.ceil(pagination(11100,48,0,48,5000).accessibleTotal!/48)).toBe(105)
    expect(pagination(20000,12,0,12,20000).accessibleTotal).toBe(10008)
  })
})
