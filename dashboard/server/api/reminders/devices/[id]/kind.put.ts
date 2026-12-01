import { z } from 'zod'
import { getDb } from '../../../../db/client'
import { DEVICE_KINDS, type DeviceKind, setDeviceKind } from '../../../../reminders/devices'

const Params = z.object({ id: z.coerce.number().int().positive() })
const Body = z.object({ kind: z.enum(DEVICE_KINDS as [DeviceKind, ...DeviceKind[]]).nullable() })

/** Settings › Reminders: what a device is (Mac, iPhone, Android), or not set. Only devices with a kind get reminders. */
export default defineEventHandler(async (event) => {
  const { id } = await getValidatedRouterParams(event, Params.parse)
  const { kind } = await readValidatedBody(event, Body.parse)
  await setDeviceKind(getDb(), id, kind)
  return { ok: true }
})
