import { defineJob } from '../jobs/runner'
import { localDate } from '../lib/dates'
import { getSetting } from '../settings/store'
import { reminderConfig } from './config'
import { listReminderDevices } from './devices'
import { NtfyError } from './ntfy'
import { hhmm, sendReminder } from './send'

/**
 * The phone test's overnight check (stage 3, build 1): at 02:00 and 05:00, a silent message to every device with a
 * topic, to see whether ntfy survives the night on each phone. Runs only while `reminders.overnightCheckUntil`
 * (YYYY-MM-DD) is today or later.
 */
export const remindersOvernightCheck = defineJob({
  name: 'reminders-overnight-check',
  cron: '0 2,5 * * *',
  async run({ db, now }) {
    const until = await getSetting<string>(db, 'reminders.overnightCheckUntil')
    const at = now()
    if (!until || until < localDate(at)) return { sent: 0 }
    const cfg = reminderConfig()
    if (!cfg) return { sent: 0, notSetUp: true }
    let sent = 0
    let failed = 0
    for (const d of await listReminderDevices(db)) {
      if (!d.topic) continue
      try {
        await sendReminder(db, cfg, { kind: 'overnight', deviceTokenId: d.deviceTokenId, topic: d.topic, title: 'Overnight check', message: `Sent at ${hhmm(at)}.`, priority: 1 })
        sent++
      } catch (e) {
        if (!(e instanceof NtfyError)) throw e
        failed++
      }
    }
    return { sent, failed }
  },
})
