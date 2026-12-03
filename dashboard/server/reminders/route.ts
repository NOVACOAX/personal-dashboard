import type { ReminderDevice } from './devices'
import { ASLEEP, type Kind, MAC_ACTIVE } from './presence'

const newestToken = (a: ReminderDevice, b: ReminderDevice) => (b.lastUsedAt ?? '').localeCompare(a.lastUsedAt ?? '')

/**
 * The one device a reminder goes to (spec §6), or null when nothing was in use within ASLEEP. Devices without a topic
 * or a kind don't exist here.
 * 1. The Mac, if used within MAC_ACTIVE, it has a device that fetched its ntfy login, and Hearth's newest ping says
 *    its listener is open (`macListening`).
 * 2. Otherwise the phone (with a device) used most recently, also when the TV is the newest signal.
 * 3. No phone use known: the phone device whose token was used last.
 */
export function pickDevice(last: Partial<Record<Kind, Date>>, devices: ReminderDevice[], now: Date, macListening: boolean): ReminderDevice | null {
  const usable = devices.filter(d => d.topic && d.kind).sort(newestToken)
  const newest = Math.max(...Object.values(last).map(d => d.getTime()), -Infinity)
  if (!usable.length || now.getTime() - newest > ASLEEP) return null

  const mac = usable.find(d => d.kind === 'mac' && d.subscribed)
  if (mac && macListening && last.mac && now.getTime() - last.mac.getTime() <= MAC_ACTIVE) return mac

  const phones = usable.filter(d => d.kind === 'iphone' || d.kind === 'android')
  const used = phones.filter(d => last[d.kind!]).sort((a, b) => last[b.kind!]!.getTime() - last[a.kind!]!.getTime())
  return used[0] ?? phones[0] ?? null
}
