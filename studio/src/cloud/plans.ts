// What people can buy, and how long a video of our studio may be. Used by both studios (on one machine and at Cloudflare) and by the
// program in the container, so each number exists once. The phone has its own copy in app/src/lib/cloud.ts, and app/test/cloud.test.mjs compares them.

/** One payment. These videos never expire: the App Store forbids that for anything bought once (App Review Guideline 3.1.1). */
export const PACKS: Record<string, number> = { videos_40: 40 }

/** Renews by itself. So many new videos with every month that was paid for, and what is left of the month before is gone then. */
export const MONTHLY: Record<string, number> = { monthly_20: 20 }

/** Google Play writes "monthly_20:monthly", with the name of the base plan. Apple, and RevenueCat's own list of what somebody has, write "monthly_20". */
export const productOf = (id: string): string => id.split(':')[0]!

/** In seconds. A film plays 1.15 times as fast as it was spoken (pipeline/finish.ts), so this much talking is a film of 2 minutes. */
export const LONGEST_RECORDING = 138
export const TOO_LONG = 'Our studio makes videos of up to 2 minutes. For that a recording can be up to 2 minutes and 18 seconds long, because the video plays a little faster than you talk. This one is longer.'
