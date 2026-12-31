// The phone's notifications, by the rules of iOS: one place for each identifier, a timer that runs also while the app sleeps, and the app is only asked what
// to do with one while it is in front.
import { AppState } from './rn.mjs'
/** What the person really got to see, and what was put away again. */
export const log = globalThis.__notes ??= []
export const perm = (globalThis.__perm ??= { granted: true, canAskAgain: true, asked: 0, answer: true })
const waiting = (globalThis.__waiting ??= new Map())
let handler
const show = async n => {
  waiting.delete(n.identifier)
  if (!perm.granted) return
  const how = AppState.currentState === 'active' ? await handler.handleNotification({ request: n }) : { shouldShowBanner: true }
  if (how.shouldShowBanner) log.push(['show', n.identifier, n.content.title, n.content.body])
}
export const setNotificationHandler = h => void (handler = h)
export const scheduleNotificationAsync = async n => {
  clearTimeout(waiting.get(n.identifier))
  waiting.delete(n.identifier)
  if (n.trigger?.type === 'timeInterval') waiting.set(n.identifier, setTimeout(show, n.trigger.seconds * 1000, n))
  else await show(n)
}
export const cancelScheduledNotificationAsync = async id => (clearTimeout(waiting.get(id)), void waiting.delete(id))
export const dismissNotificationAsync = async id => void log.push(['dismiss', id])
export const getPermissionsAsync = async () => ({ granted: perm.granted, canAskAgain: perm.canAskAgain })
export const requestPermissionsAsync = async () => (perm.asked++, Object.assign(perm, { granted: perm.answer, canAskAgain: false }))
export const SchedulableTriggerInputTypes = { TIME_INTERVAL: 'timeInterval' }
export const AndroidImportance = {}
export const getExpoPushTokenAsync = async () => ({ data: 'x' })
export const getLastNotificationResponse = () => null
