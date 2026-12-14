import type { CommerceAddress, CustomerView } from '#shared/types/private-commerce'
/** Form fields for the existing Medusa address; not a new domain/address model. */
export function checkoutAddress(source?: CommerceAddress | CustomerView['addresses'][number] | null): Record<keyof CommerceAddress, string> {
  return { first_name: source?.first_name ?? '', last_name: source?.last_name ?? '', phone: source?.phone ?? '', company: source?.company ?? '', address_1: source?.address_1 ?? '', address_2: source?.address_2 ?? '', city: source?.city ?? '', province: source?.province ?? '', postal_code: source?.postal_code ?? '', country_code: source?.country_code ?? '' }
}
export function checkoutAddressReady(address: CommerceAddress | null | undefined): boolean {
  return Boolean(address?.first_name?.trim() && address.last_name?.trim() && address.address_1?.trim() && address.city?.trim() && address.country_code?.trim())
}
