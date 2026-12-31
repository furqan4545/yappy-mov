// RevenueCat on the phone: what the store offers, and what happens when somebody pays, restores or opens the store's own page.
import { createRequire } from 'node:module'
// The real numbers of its errors.
export const { PURCHASES_ERROR_CODE } = createRequire(import.meta.url)('@revenuecat/purchases-typescript-internal')

export const shop = (globalThis.__shop ??= {
  offers: [], allowed: true, managementURL: null,
  /** What was called, in order. */
  calls: [],
  /** What the store does when somebody pays or restores. A code it returns is an error of RevenueCat. */
  pay: async _pack => {}, restore: async () => {},
})
const answer = code => { if (code) throw Object.assign(new Error('from the store'), { code }) }
export default {
  configure: ({ apiKey, appUserID }) => void shop.calls.push(`open ${apiKey} ${appUserID}`),
  logIn: async id => void shop.calls.push(`open again ${id}`),
  logOut: async () => {},
  canMakePayments: async () => shop.allowed,
  getOfferings: async () => ({ all: { credits: { availablePackages: shop.offers } } }),
  purchasePackage: async p => (shop.calls.push(`pay ${p.product.identifier}`), answer(await shop.pay(p))),
  restorePurchases: async () => (shop.calls.push('restore'), answer(await shop.restore())),
  getCustomerInfo: async () => ({ managementURL: shop.managementURL }),
  showManageSubscriptions: async () => void shop.calls.push('manage'),
}
